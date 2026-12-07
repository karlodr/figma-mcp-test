// Exports every local variable collection as a DTCG token file:
//   <collection-slug>.tokens.json  →  { "<collection-slug>": { …nested by variable name… } }
// plus local text and effect styles as styles.tokens.json (see exportStyles).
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
// Styles export: local text styles and effect styles → styles.tokens.json
//   text/<style path>    $type typography  (font family, size, weight, line height, letter spacing…)
//   shadow/<style path>  $type shadow      (drop and inner shadows, several layers allowed)
//   blur/<style path>    $type dimension   (layer blur radius)
// Values bound to variables become {collection.path} references.

var WEIGHTS = [
  [/thin|hairline/, 100],
  [/extra[\s-]?light|ultra[\s-]?light/, 200],
  [/light/, 300],
  [/semi[\s-]?bold|demi[\s-]?bold/, 600],
  [/extra[\s-]?bold|ultra[\s-]?bold|heavy/, 800],
  [/black/, 900],
  [/medium/, 500],
  [/bold/, 700],
];

function weightFromStyle(style) {
  var name = String(style || "").toLowerCase();
  for (var i = 0; i < WEIGHTS.length; i++) {
    if (WEIGHTS[i][0].test(name)) return WEIGHTS[i][1];
  }
  return 400;
}

function styleAlias(style, key) {
  return style.boundVariables && style.boundVariables[key] ? style.boundVariables[key] : null;
}

async function boundOr(style, key, fallback, warnings) {
  var alias = styleAlias(style, key);
  if (alias) {
    var ref = await reference(alias, warnings);
    if (ref) return ref;
  }
  return fallback;
}

function lineHeightValue(lineHeight) {
  if (!lineHeight || lineHeight.unit === "AUTO") return "normal";
  if (lineHeight.unit === "PERCENT") return round(lineHeight.value / 100);
  return { value: round(lineHeight.value), unit: "px" };
}

function letterSpacingValue(letterSpacing) {
  if (!letterSpacing) return { value: 0, unit: "px" };
  if (letterSpacing.unit === "PERCENT") return { value: round(letterSpacing.value / 100), unit: "em" };
  return { value: round(letterSpacing.value), unit: "px" };
}

var TEXT_CASE = { UPPER: "uppercase", LOWER: "lowercase", TITLE: "capitalize" };
var TEXT_DECORATION = { UNDERLINE: "underline", STRIKETHROUGH: "line-through" };

async function textStyleToken(style, warnings) {
  var value = {
    fontFamily: await boundOr(style, "fontFamily", style.fontName.family, warnings),
    fontSize: await boundOr(style, "fontSize", { value: round(style.fontSize), unit: "px" }, warnings),
    fontWeight: await boundOr(style, "fontWeight", weightFromStyle(style.fontName.style), warnings),
    lineHeight: await boundOr(style, "lineHeight", lineHeightValue(style.lineHeight), warnings),
    letterSpacing: await boundOr(style, "letterSpacing", letterSpacingValue(style.letterSpacing), warnings),
  };
  if (/italic|oblique/i.test(style.fontName.style)) value.fontStyle = "italic";
  if (TEXT_CASE[style.textCase]) value.textTransform = TEXT_CASE[style.textCase];
  if (TEXT_DECORATION[style.textDecoration]) value.textDecoration = TEXT_DECORATION[style.textDecoration];

  var token = { $type: "typography", $value: value };
  if (style.description) token.$description = style.description;
  return token;
}

async function effectField(effect, key, fallback, warnings) {
  var alias = effect.boundVariables && effect.boundVariables[key];
  if (alias) {
    var ref = await reference(alias, warnings);
    if (ref) return ref;
  }
  return fallback;
}

async function shadowLayer(effect, warnings) {
  var layer = {
    color: await effectField(effect, "color", toHex(effect.color), warnings),
    offsetX: await effectField(effect, "offsetX", { value: round(effect.offset.x), unit: "px" }, warnings),
    offsetY: await effectField(effect, "offsetY", { value: round(effect.offset.y), unit: "px" }, warnings),
    blur: await effectField(effect, "radius", { value: round(effect.radius), unit: "px" }, warnings),
    spread: await effectField(effect, "spread", { value: round(effect.spread || 0), unit: "px" }, warnings),
  };
  if (effect.type === "INNER_SHADOW") layer.inset = true;
  return layer;
}

async function exportStyles() {
  var warnings = [];
  var tree = { $extensions: { "com.figma": { file: figma.root.name, kind: "styles" } } };
  var counts = { text: 0, shadow: 0, blur: 0 };

  var textStyles = await figma.getLocalTextStylesAsync();
  for (var t = 0; t < textStyles.length; t++) {
    var textStyle = textStyles[t];
    setPath(tree, ["text"].concat(textStyle.name.split("/").map(slug)), await textStyleToken(textStyle, warnings), warnings);
    counts.text++;
  }

  var effectStyles = await figma.getLocalEffectStylesAsync();
  for (var e = 0; e < effectStyles.length; e++) {
    var effectStyle = effectStyles[e];
    var path = effectStyle.name.split("/").map(slug);
    var visible = effectStyle.effects.filter(function (fx) { return fx.visible !== false; });
    var shadows = visible.filter(function (fx) { return fx.type === "DROP_SHADOW" || fx.type === "INNER_SHADOW"; });
    var blurs = visible.filter(function (fx) { return fx.type === "LAYER_BLUR"; });
    var backgroundBlurs = visible.filter(function (fx) { return fx.type === "BACKGROUND_BLUR"; });

    if (shadows.length > 0) {
      var layers = [];
      for (var l = 0; l < shadows.length; l++) layers.push(await shadowLayer(shadows[l], warnings));
      var shadowToken = { $type: "shadow", $value: layers.length === 1 ? layers[0] : layers };
      if (effectStyle.description) shadowToken.$description = effectStyle.description;
      setPath(tree, ["shadow"].concat(path), shadowToken, warnings);
      counts.shadow++;
    }
    var blur = blurs.length > 0 ? blurs[0] : backgroundBlurs[0];
    if (blur) {
      var blurToken = { $type: "dimension", $value: await effectField(blur, "radius", { value: round(blur.radius), unit: "px" }, warnings) };
      if (blur.type === "BACKGROUND_BLUR") blurToken.$extensions = { "com.figma": { backdrop: true } };
      setPath(tree, ["blur"].concat(path), blurToken, warnings);
      counts.blur++;
    }
    if (shadows.length === 0 && !blur) warnings.push("Effect style " + effectStyle.name + " has no visible effects");
  }

  var total = counts.text + counts.shadow + counts.blur;
  return {
    name: "styles.tokens.json",
    collection: "Text and effect styles",
    count: total,
    modes: 1,
    summary: counts.text + " text · " + counts.shadow + " shadow · " + counts.blur + " blur",
    warnings: warnings,
    content: total > 0 ? JSON.stringify({ styles: tree }, null, 2) + "\n" : null,
  };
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

/** Where a node sits on the exported image, in Figma px (multiply by image.scale for image px). */
function boundsIn(node, origin) {
  var box = node.absoluteBoundingBox;
  if (!box || !origin) return undefined;
  return { x: round(box.x - origin.x), y: round(box.y - origin.y), width: round(box.width), height: round(box.height) };
}

async function serializeSet(node, warnings, origin) {
  var variants = node.type === "COMPONENT_SET" ? node.children : [node];
  var out = { name: node.name, id: node.id, properties: propertyDefinitions(node), variants: [] };
  // Designer notes for the usage docs (<Name>.mdx): description and documentation links.
  var description = node.descriptionMarkdown || node.description;
  if (description) out.description = description;
  var links = (node.documentationLinks || []).map(function (l) { return l.uri; }).filter(Boolean);
  if (links.length > 0) out.links = links;
  for (var i = 0; i < variants.length; i++) {
    var variant = variants[i];
    if (variant.type !== "COMPONENT") continue;
    var entry = {
      name: variant.name,
      id: variant.id,
      props: variant.variantProperties || {},
      tree: await serializeNode(variant, 0, warnings),
    };
    if (variant.description) entry.description = variant.description;
    var bounds = boundsIn(variant, origin);
    if (bounds) entry.bounds = bounds;
    out.variants.push(entry);
  }
  return out;
}

// One PNG of the whole set (or the selected frame), used by `pnpm ds:visual` to
// crop each variant via its bounds. 2x unless that gets too large.
var MAX_IMAGE_SIDE = 8192;

async function exportImage(node, warnings) {
  if (typeof node.exportAsync !== "function") return null;
  var origin = node.absoluteRenderBounds || node.absoluteBoundingBox;
  if (!origin) return null;
  var scale = Math.max(origin.width, origin.height) * 2 > MAX_IMAGE_SIDE ? 1 : 2;
  try {
    var bytes = await node.exportAsync({ format: "PNG", constraint: { type: "SCALE", value: scale } });
    return { bytes: bytes, scale: scale, origin: origin };
  } catch (error) {
    warnings.push("PNG export failed: " + String(error && error.message ? error.message : error));
    return null;
  }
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
  // Image of the set itself when one set is selected (also for an instance), else the selected frame.
  var image = await exportImage(roots.length === 1 ? roots[0] : node, warnings);
  var sets = [];
  for (var i = 0; i < roots.length; i++) sets.push(await serializeSet(roots[i], warnings, image ? image.origin : null));

  var name = pascal(requestedName || node.name) || "Component";
  var fileKey = figma.fileKey || null;
  var spec = {
    format: "figma-component-spec/1",
    name: name,
    file: { name: figma.root.name, key: fileKey },
    node: { id: node.id, name: node.name, type: node.type },
    url: fileKey ? "https://www.figma.com/design/" + fileKey + "/?node-id=" + node.id.replace(":", "-") : null,
    image: image
      ? { file: name + ".figma.png", scale: image.scale, width: round(image.origin.width), height: round(image.origin.height) }
      : null,
    sets: sets,
    warnings: warnings,
  };
  return {
    name: name + ".figma.json",
    content: JSON.stringify(spec, null, 2) + "\n",
    image: image ? { name: name + ".figma.png", bytes: image.bytes } : null,
    warnings: warnings,
    sets: sets.length,
  };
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
      var styles = await exportStyles();
      if (styles.content) files.push(styles);
      figma.ui.postMessage({ type: "files", files: files, fileName: figma.root.name });
    } catch (error) {
      figma.ui.postMessage({ type: "error", message: String(error && error.message ? error.message : error) });
    }
  }
  if (message.type === "close") figma.closePlugin();
};
