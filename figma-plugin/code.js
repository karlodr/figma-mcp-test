// Exports every local variable collection as a DTCG token file:
//   <collection-slug>.tokens.json  →  { "<collection-slug>": { …nested by variable name… } }
//
// - Default mode → $value. Other modes → $extensions["com.figma"].modes.
// - Aliases → "{collection.path.to.variable}" references.
// - Plain JS on purpose: no build step. Avoids ?. and ?? for older plugin runtimes.

figma.showUI(__html__, { width: 520, height: 600, themeColors: true });

function slug(text) {
  return String(text)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function hexByte(n) {
  var v = Math.round(Math.min(1, Math.max(0, n)) * 255).toString(16).toUpperCase();
  return v.length === 1 ? "0" + v : v;
}

function toHex(color) {
  var hex = "#" + hexByte(color.r) + hexByte(color.g) + hexByte(color.b);
  if (color.a !== undefined && color.a < 1) hex += hexByte(color.a);
  return hex;
}

function round(n) {
  return Math.round(n * 10000) / 10000;
}

var NUMBER_NAME = /(columns|count|opacity|z-?index|ratio|scale|order)/i;
var WEIGHT_NAME = /weight/i;
var FAMILY_NAME = /(font|family|typeface)/i;

function hasScope(variable, scope) {
  return variable.scopes && variable.scopes.indexOf(scope) !== -1;
}

function tokenType(variable) {
  if (variable.resolvedType === "COLOR") return "color";
  if (variable.resolvedType === "FLOAT") {
    if (hasScope(variable, "FONT_WEIGHT") || WEIGHT_NAME.test(variable.name)) return "fontWeight";
    if (hasScope(variable, "OPACITY") || NUMBER_NAME.test(variable.name)) return "number";
    return "dimension";
  }
  if (variable.resolvedType === "STRING") {
    if (hasScope(variable, "FONT_FAMILY") || FAMILY_NAME.test(variable.name)) return "fontFamily";
    return "string";
  }
  return null; // BOOLEAN is not exported
}

function literal(type, raw) {
  if (type === "color") return toHex(raw);
  if (type === "dimension") return { value: round(raw), unit: "px" };
  if (type === "number" || type === "fontWeight") return round(raw);
  return raw;
}

var collectionCache = {};
async function getCollection(id) {
  if (!collectionCache[id]) {
    collectionCache[id] = await figma.variables.getVariableCollectionByIdAsync(id);
  }
  return collectionCache[id];
}

async function reference(alias, warnings) {
  var target = await figma.variables.getVariableByIdAsync(alias.id);
  if (!target) {
    warnings.push("Alias to a missing variable (" + alias.id + ")");
    return null;
  }
  var collection = await getCollection(target.variableCollectionId);
  if (!collection) {
    warnings.push("Alias to " + target.name + " in an unavailable collection");
    return null;
  }
  var path = [slug(collection.name)].concat(target.name.split("/").map(slug));
  return "{" + path.join(".") + "}";
}

async function exportValue(type, raw, warnings) {
  if (raw && typeof raw === "object" && raw.type === "VARIABLE_ALIAS") {
    return reference(raw, warnings);
  }
  return literal(type, raw);
}

function setPath(tree, path, token, warnings) {
  var node = tree;
  for (var i = 0; i < path.length - 1; i++) {
    var key = path[i];
    if (node[key] && node[key].$value !== undefined) {
      warnings.push("Skipped " + path.join("/") + ": " + path.slice(0, i + 1).join("/") + " is already a token");
      return;
    }
    if (!node[key]) node[key] = {};
    node = node[key];
  }
  var leaf = path[path.length - 1];
  if (node[leaf]) {
    warnings.push("Skipped duplicate " + path.join("/"));
    return;
  }
  node[leaf] = token;
}

async function exportCollections() {
  var collections = await figma.variables.getLocalVariableCollectionsAsync();
  var files = [];

  for (var c = 0; c < collections.length; c++) {
    var collection = collections[c];
    var key = slug(collection.name);
    var warnings = [];
    var defaultMode = collection.modes.filter(function (m) {
      return m.modeId === collection.defaultModeId;
    })[0];
    var otherModes = collection.modes.filter(function (m) {
      return m.modeId !== collection.defaultModeId;
    });

    var tree = {
      $extensions: {
        "com.figma": {
          file: figma.root.name,
          collection: collection.name,
          defaultMode: defaultMode ? slug(defaultMode.name) : null,
          modes: collection.modes.map(function (m) {
            return slug(m.name);
          }),
        },
      },
    };
    var count = 0;

    for (var v = 0; v < collection.variableIds.length; v++) {
      var variable = await figma.variables.getVariableByIdAsync(collection.variableIds[v]);
      if (!variable) continue;
      var type = tokenType(variable);
      if (!type) continue;

      var value = await exportValue(type, variable.valuesByMode[collection.defaultModeId], warnings);
      if (value === null) continue;

      var token = { $type: type, $value: value };
      if (variable.description) token.$description = variable.description;

      if (otherModes.length > 0) {
        var modes = {};
        for (var m = 0; m < otherModes.length; m++) {
          var modeValue = await exportValue(type, variable.valuesByMode[otherModes[m].modeId], warnings);
          if (modeValue !== null) modes[slug(otherModes[m].name)] = modeValue;
        }
        token.$extensions = { "com.figma": { modes: modes } };
      }

      setPath(tree, variable.name.split("/").map(slug), token, warnings);
      count++;
    }

    var file = {};
    file[key] = tree;
    files.push({
      name: key + ".tokens.json",
      collection: collection.name,
      count: count,
      modes: collection.modes.length,
      warnings: warnings,
      content: JSON.stringify(file, null, 2) + "\n",
    });
  }

  return files;
}

figma.ui.onmessage = async function (message) {
  if (message.type === "export") {
    try {
      var files = await exportCollections();
      figma.ui.postMessage({ type: "files", files: files, fileName: figma.root.name });
    } catch (error) {
      figma.ui.postMessage({ type: "error", message: String(error && error.message ? error.message : error) });
    }
  }
  if (message.type === "close") figma.closePlugin();
};
