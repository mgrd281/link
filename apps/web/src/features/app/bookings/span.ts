/** "2 Stunden", "1 Tag", "30 Minuten": a span in the largest whole unit, with Latin digits. */
export function spanText(locale: string, minutes: number): string {
  const [value, unit] = minutes % 1440 === 0 ? [minutes / 1440, "day"] : minutes % 60 === 0 ? [minutes / 60, "hour"] : [minutes, "minute"];
  return new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "long", numberingSystem: "latn" }).format(value);
}
