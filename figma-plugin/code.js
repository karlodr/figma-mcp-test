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

// ---------------------------------------------------------------------------
// Component spec export: the selected component set → design/components/<Name>.figma.json
// Records variant properties and, per variant, a trimmed node tree with every
// bound variable as a {collection.path} token reference.

var MAX_DEPTH = 8;

function isMixed(value) {
  return typeof value === "symbol";
}

function firstAlias(value) {
  if (!value) return null;
  if (Array.isArray(value)) return value.length > 0 ? value[0] : null;
  return value;
}

async function withToken(raw, alias, warnings) {
  if (raw === undefined || raw === null || isMixed(raw)) return undefined;
  var value = typeof raw === "number" ? round(raw) : raw;
  var ref = alias ? await reference(alias, warnings) : null;
  return ref ? { value: value, token: ref } : value;
}

async function paints(list, warnings) {
  if (!list || isMixed(list)) return undefined;
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var paint = list[i];
    if (paint.visible === false) continue;
    if (paint.type !== "SOLID") {
      out.push({ type: paint.type });
      continue;
    }
    var entry = { color: toHex({ r: paint.color.r, g: paint.color.g, b: paint.color.b, a: paint.opacity }) };
    var alias = paint.boundVariables && paint.boundVariables.color;
    if (alias) {
      var ref = await reference(alias, warnings);
      if (ref) entry.token = ref;
    }
    out.push(entry);
  }
  return out.length > 0 ? out : undefined;
}

async function styleName(id) {
  if (!id || isMixed(id)) return undefined;
  var style = await figma.getStyleByIdAsync(id);
  return style ? style.name : undefined;
}

function bound(node, key) {
  return node.boundVariables ? firstAlias(node.boundVariables[key]) : null;
}

async function serializeNode(node, depth, warnings) {
  var out = { name: node.name, type: node.type };
  if (node.visible === false) out.visible = false;
  if ("width" in node) out.size = { width: round(node.width), height: round(node.height) };

  if ("layoutMode" in node && node.layoutMode && node.layoutMode !== "NONE") {
    out.layout = {
      direction: node.layoutMode === "HORIZONTAL" ? "row" : "column",
      gap: await withToken(node.itemSpacing, bound(node, "itemSpacing"), warnings),
      padding: {
        top: await withToken(node.paddingTop, bound(node, "paddingTop"), warnings),
        right: await withToken(node.paddingRight, bound(node, "paddingRight"), warnings),
        bottom: await withToken(node.paddingBottom, bound(node, "paddingBottom"), warnings),
        left: await withToken(node.paddingLeft, bound(node, "paddingLeft"), warnings),
      },
      align: { main: node.primaryAxisAlignItems, cross: node.counterAxisAlignItems },
    };
  }
  if ("layoutSizingHorizontal" in node) {
    out.sizing = { horizontal: node.layoutSizingHorizontal, vertical: node.layoutSizingVertical };
  }
  if ("cornerRadius" in node) {
    if (!isMixed(node.cornerRadius)) {
      if (node.cornerRadius) out.radius = await withToken(node.cornerRadius, bound(node, "topLeftRadius"), warnings);
    } else {
      out.radius = {
        topLeft: await withToken(node.topLeftRadius, bound(node, "topLeftRadius"), warnings),
        topRight: await withToken(node.topRightRadius, bound(node, "topRightRadius"), warnings),
        bottomRight: await withToken(node.bottomRightRadius, bound(node, "bottomRightRadius"), warnings),
        bottomLeft: await withToken(node.bottomLeftRadius, bound(node, "bottomLeftRadius"), warnings),
      };
    }
  }
  if ("fills" in node) {
    var fills = await paints(node.fills, warnings);
    if (fills) out.fills = fills;
  }
  if ("strokes" in node) {
    var strokes = await paints(node.strokes, warnings);
    if (strokes) {
      out.strokes = strokes;
      out.strokeWeight = await withToken(node.strokeWeight, bound(node, "strokeTopWeight") || bound(node, "strokeWeight"), warnings);
    }
  }
  if ("opacity" in node && node.opacity < 1) out.opacity = round(node.opacity);
  if ("effectStyleId" in node) {
    var effect = await styleName(node.effectStyleId);
    if (effect) out.effectStyle = effect;
  }

  if (node.type === "TEXT") {
    out.text = {
      characters: node.characters,
      style: await styleName(node.textStyleId),
      fontFamily: isMixed(node.fontName) ? undefined : await withToken(node.fontName.family, bound(node, "fontFamily"), warnings),
      fontWeight: await withToken(node.fontWeight, bound(node, "fontWeight"), warnings),
      fontSize: await withToken(node.fontSize, bound(node, "fontSize"), warnings),
      lineHeight: isMixed(node.lineHeight)
        ? undefined
        : await withToken(node.lineHeight.unit === "AUTO" ? "auto" : node.lineHeight.value, bound(node, "lineHeight"), warnings),
      letterSpacing: isMixed(node.letterSpacing)
        ? undefined
        : await withToken(node.letterSpacing.value, bound(node, "letterSpacing"), warnings),
    };
  }

  if (node.type === "INSTANCE") {
    var main = await node.getMainComponentAsync();
    if (main) {
      out.component = main.parent && main.parent.type === "COMPONENT_SET" ? main.parent.name + " / " + main.name : main.name;
    }
    return out; // nested components are referenced, not expanded
  }

  if ("children" in node && depth < MAX_DEPTH) {
    var children = [];
    for (var i = 0; i < node.children.length; i++) {
      children.push(await serializeNode(node.children[i], depth + 1, warnings));
    }
    if (children.length > 0) out.children = children;
  }
  return out;
}

function propertyDefinitions(node) {
  var defs = node.componentPropertyDefinitions || {};
  var out = {};
  Object.keys(defs).forEach(function (key) {
    var def = defs[key];
    var entry = { type: def.type, default: def.defaultValue };
    if (def.variantOptions) entry.values = def.variantOptions;
    out[key.split("#")[0]] = entry;
  });
  return out;
}

async function serializeSet(node, warnings) {
  var variants = node.type === "COMPONENT_SET" ? node.children : [node];
  var out = { name: node.name, id: node.id, properties: propertyDefinitions(node), variants: [] };
  for (var i = 0; i < variants.length; i++) {
    var variant = variants[i];
    if (variant.type !== "COMPONENT") continue;
    out.variants.push({
      name: variant.name,
      id: variant.id,
      props: variant.variantProperties || {},
      tree: await serializeNode(variant, 0, warnings),
    });
  }
  return out;
}

async function componentRoots(node) {
  if (node.type === "COMPONENT_SET") return [node];
  if (node.type === "INSTANCE") {
    var main = await node.getMainComponentAsync();
    return main ? componentRoots(main) : [];
  }
  if (node.type === "COMPONENT") {
    return node.parent && node.parent.type === "COMPONENT_SET" ? [node.parent] : [node];
  }
  if ("findAll" in node) {
    // A frame or section around a family of sets (Chip, Small Chip, …)
    return node.findAll(function (n) {
      return n.type === "COMPONENT_SET" || (n.type === "COMPONENT" && (!n.parent || n.parent.type !== "COMPONENT_SET"));
    });
  }
  return [];
}

function pascal(name) {
  return String(name)
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map(function (part) {
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join("");
}

async function exportComponent(requestedName) {
  var selection = figma.currentPage.selection;
  if (selection.length !== 1) throw new Error("Select exactly one component set, component, instance or frame.");
  var node = selection[0];
  var roots = await componentRoots(node);
  if (roots.length === 0) throw new Error("The selection has no components.");

  var warnings = [];
  var sets = [];
  for (var i = 0; i < roots.length; i++) sets.push(await serializeSet(roots[i], warnings));

  var name = pascal(requestedName || node.name) || "Component";
  var fileKey = figma.fileKey || null;
  var spec = {
    format: "figma-component-spec/1",
    name: name,
    file: { name: figma.root.name, key: fileKey },
    node: { id: node.id, name: node.name, type: node.type },
    url: fileKey ? "https://www.figma.com/design/" + fileKey + "/?node-id=" + node.id.replace(":", "-") : null,
    sets: sets,
    warnings: warnings,
  };
  return { name: name + ".figma.json", content: JSON.stringify(spec, null, 2) + "\n", warnings: warnings, sets: sets.length };
}

function postSelection() {
  var selection = figma.currentPage.selection;
  figma.ui.postMessage({
    type: "selection",
    name: selection.length === 1 ? pascal(selection[0].name) : "",
    nodeType: selection.length === 1 ? selection[0].type : null,
  });
}

figma.on("selectionchange", postSelection);
postSelection();

figma.ui.onmessage = async function (message) {
  if (message.type === "export-component") {
    try {
      var file = await exportComponent(message.name);
      figma.ui.postMessage({ type: "component", file: file });
    } catch (error) {
      figma.ui.postMessage({ type: "error", message: String(error && error.message ? error.message : error) });
    }
  }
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
