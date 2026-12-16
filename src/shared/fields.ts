// A widget's settings as the widget menu draws them: one entry per field a
// form can edit. The server builds them from each type's schema
// (src/server/fields.ts) and leaves out every secret.

export type FieldKind = "text" | "number" | "boolean" | "choice" | "list";

export type Field = {
  key: string;
  label: string;
  kind: FieldKind;
  // The values a choice allows, or suggestions for a text field.
  options?: string[];
  min?: number;
  max?: number;
  integer?: boolean;
  // What the widget uses when the field is left out of dashboard.yaml.
  default?: string | number | boolean | string[];
  // Whether the field may be left out, so the form can clear it.
  optional: boolean;
  // Set in .env through ${NAME}: the form shows it but cannot change it.
  locked?: boolean;
};

// What GET /api/widgets/fields answers for the first page: each widget's
// editable fields, in config order, and the keys only dashboard.yaml can change.
export type WidgetFields = { fields: Field[]; elsewhere: string[] };

export type ShowMode = "always" | "standby" | "off";

// One change the widget menu makes to a widget.
export type WidgetOp = { op: "show"; show: ShowMode } | { op: "set"; values: Record<string, string | number | boolean | string[] | null> } | { op: "move"; index: number };
