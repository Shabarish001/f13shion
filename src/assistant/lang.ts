// Which language did the user speak or type? en, de or es (the app's three), from the words themselves. Instant.
export type Lang = "en" | "de" | "es";

const DE = /\b(mach|mache|die|der|das|den|dem|und|ist|bitte|größe|grösse|ärmel|kragen|tasche|manschetten?|rückgängig|zurück|ich|nicht|wie|was|welche[rs]?|hör|auf|jetzt|noch|mit|ohne|aus|ein|eine|einen|kleid|hemd|hose|rock|jacke|mantel|farbe|stoff|länger|kürzer|zeig|mir|bist|gib|neu|zeichne|grün|rot|blau|schwarz|weiß|gelb|grau|streifen|karo|punkte|fabrikpaket|danke|hallo|ja|nein)\b/giu;
const ES = /\b(haz|hazlo|hazla|pon|ponle|el|la|los|las|y|de|del|con|sin|por|favor|mangas?|cuello|bolsillo|puños?|talla|qué|que|cómo|como|cuál|deshacer|deshaz|más|menos|es|está|un|una|vestido|camisa|pantalón|pantalones|falda|chaqueta|abrigo|color|tela|rojo|roja|rojas|azul|verde|negro|negra|blanco|blanca|amarillo|gris|rayas|cuadros|lunares|gracias|hola|sí|para|deja|escuchar|dibuja|nuevo|nueva)\b/giu;

/** Best guess of the language of `text`; `fallback` when there are no clues (e.g. "size L"). */
export function detectLang(text: string, fallback: Lang = "en"): Lang {
  const t = text.toLowerCase();
  let de = (t.match(DE) ?? []).length + (/[äöüß]/.test(t) ? 2 : 0);
  let es = (t.match(ES) ?? []).length + (/[ñ¿¡]|[áéíóú]/.test(t) ? 2 : 0);
  // English words that look like ours: "die" (dye), "die" is rare in commands; "es"/"de" appear in names.
  const en = (t.match(/\b(the|make|it|and|is|what|which|please|sleeves?|collar|pocket|size|undo|put|on|add|remove|longer|shorter|stop|listening|show|me|how|color|colour|fabric|stripes|red|blue|green|black|white|navy|yes|no|thanks|hello|now|with|shirt|dress|trousers|pants|skirt|coat|jacket|hoodie|wool|linen|cotton|silk|denim|leather|lapels?|length|waisted|wide|leg|light|dark|striped|oxford|poplin|short|long|sleeveless|button|down|pleated|double|breasted|peak|wrap|neck|midi|maxi|mini|flowy|summer|wedding|for|something|add|bee|chest)\b/g) ?? []).length;
  if (de === 0 && es === 0) return en > 0 ? "en" : fallback;
  if (en > de && en > es) return "en";
  if (de === es) return fallback === "en" ? (de > en ? "de" : "en") : fallback;
  return de > es ? "de" : "es";
}
