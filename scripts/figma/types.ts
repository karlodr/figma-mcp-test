export type FigmaColor = {
  r: number;
  g: number;
  b: number;
  a: number;
};

export type FigmaVariableAlias = {
  type: "VARIABLE_ALIAS";
  id: string;
};

export type FigmaVariableValue =
  | FigmaColor
  | FigmaVariableAlias
  | number
  | string
  | boolean;

export type FigmaVariable = {
  id: string;
  name: string;
  key: string;
  variableCollectionId: string;
  resolvedType: "COLOR" | "FLOAT" | "STRING" | "BOOLEAN";
  valuesByMode: Record<string, FigmaVariableValue>;
  remote: boolean;
  description: string;
  hiddenFromPublishing: boolean;
  scopes: string[];
  codeSyntax: Record<string, string>;
};

export type FigmaVariableCollection = {
  id: string;
  name: string;
  key: string;
  modes: Array<{ modeId: string; name: string }>;
  defaultModeId: string;
  remote: boolean;
  hiddenFromPublishing: boolean;
  variableIds: string[];
};

export type FigmaLocalVariablesResponse = {
  status: number;
  error: boolean;
  meta: {
    variables: Record<string, FigmaVariable>;
    variableCollections: Record<string, FigmaVariableCollection>;
  };
};

export type FigmaComponent = {
  key: string;
  name: string;
  description: string;
  componentSetId?: string;
  documentationLinks: unknown[];
};

export type FigmaFileResponse = {
  name: string;
  lastModified: string;
  thumbnailUrl: string;
  version: string;
  role: string;
  editorType: string;
  linkAccess: string;
  components: Record<string, FigmaComponent>;
  componentSets: Record<string, FigmaComponent>;
  schemaVersion: number;
  styles: Record<string, unknown>;
  document: unknown;
};

export type ParsedFigmaUrl = {
  fileKey: string;
  nodeId?: string;
};

export type MappedToken = {
  cssVar: string;
  value: string;
  collection: string;
  collectionKind:
    | "primitive-color"
    | "primitive-type"
    | "semantic-color"
    | "semantic-type"
    | "spacing"
    | "border"
    | "breakpoints"
    | "grid"
    | "other";
  resolvedType: FigmaVariable["resolvedType"];
  figmaName: string;
};
