/**
 * Validador del subconjunto de JSON Schema que usan las herramientas.
 * Un modelo de IA puede pedir cualquier cosa: nada se ejecuta sin pasar por aquí.
 */
export function validate(schema, value, path = 'argumentos') {
  const errors = [];
  const fail = (message) => errors.push(`${path}: ${message}`);

  switch (schema.type) {
    case 'object': {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        fail('se esperaba un objeto');
        break;
      }
      const properties = schema.properties ?? {};
      for (const key of schema.required ?? []) {
        if (!Object.hasOwn(value, key)) errors.push(`${path}.${key}: falta`);
      }
      for (const key of Object.keys(value)) {
        if (Object.hasOwn(properties, key)) errors.push(...validate(properties[key], value[key], `${path}.${key}`));
        else errors.push(`${path}.${key}: no se admite`);
      }
      break;
    }
    case 'string':
      if (typeof value !== 'string') fail('se esperaba texto');
      break;
    case 'boolean':
      if (typeof value !== 'boolean') fail('se esperaba verdadero o falso');
      break;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) fail('se esperaba un número');
      else if (schema.minimum !== undefined && value < schema.minimum) fail(`mínimo ${schema.minimum}`);
      else if (schema.maximum !== undefined && value > schema.maximum) fail(`máximo ${schema.maximum}`);
      break;
    default:
      fail(`tipo de esquema no admitido: ${schema.type}`);
  }
  if (schema.enum && !schema.enum.includes(value)) fail(`debe ser uno de: ${schema.enum.join(', ')}`);
  return errors;
}
