export function freeName(name, takenNames) {
  let candidate = name;
  for (let i = 2; takenNames.includes(candidate); i++) candidate = `${name} ${i}`;
  return candidate;
}
