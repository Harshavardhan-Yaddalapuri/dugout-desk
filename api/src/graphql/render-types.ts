import {
  type GraphQLObjectType,
  type GraphQLSchema,
  type GraphQLType,
  isListType,
  isNonNullType,
  isObjectType,
} from "graphql";

export function renderTypes(schema: GraphQLSchema): string {
  const blocks: string[] = [];
  const types = Object.values(schema.getTypeMap())
    .filter((type): type is GraphQLObjectType => isObjectType(type) && !type.name.startsWith("__"))
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const type of types) {
    blocks.push(renderObject(type));
    if (type.name === "Query") {
      const args = renderArgs(type);
      if (args.length > 0) {
        blocks.push(args);
      }
    }
  }
  return `${blocks.join("\n\n")}\n`;
}

function renderObject(type: GraphQLObjectType): string {
  const fields = Object.values(type.getFields())
    .map((field) => `  ${field.name}: ${renderType(field.type)};`)
    .join("\n");
  return `export type ${type.name} = {\n${fields}\n};`;
}

function renderArgs(type: GraphQLObjectType): string {
  const blocks: string[] = [];
  for (const field of Object.values(type.getFields())) {
    if (field.args.length === 0) {
      continue;
    }
    const args = field.args.map((arg) => `  ${arg.name}: ${renderType(arg.type)};`).join("\n");
    const title = field.name.slice(0, 1).toUpperCase() + field.name.slice(1);
    blocks.push(`export type Query${title}Args = {\n${args}\n};`);
  }
  return blocks.join("\n\n");
}

function renderType(type: GraphQLType, nonNull = false): string {
  if (isNonNullType(type)) {
    return renderType(type.ofType, true);
  }
  const inner = isListType(type) ? `Array<${renderType(type.ofType)}>` : scalarName(type.name);
  return nonNull ? inner : `${inner} | null`;
}

function scalarName(name: string): string {
  switch (name) {
    case "String":
    case "ID":
      return "string";
    case "Int":
    case "Float":
      return "number";
    case "Boolean":
      return "boolean";
    default:
      return name;
  }
}
