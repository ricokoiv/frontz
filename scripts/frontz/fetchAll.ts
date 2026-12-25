import { CITIES } from "./cities";
import { loadCity } from "./fetchCity";
for (const [key, city] of Object.entries(CITIES)) {
  const e = await loadCity(key, city);
  console.log(key, e.length, "elements");
}
