// Which language did the user speak or type? en, de, es or pt, from the words themselves. Instant.
export type Lang = "en" | "de" | "es" | "pt";

const DE = /\b(mach|mache|die|der|das|den|dem|und|ist|bitte|größe|grösse|ärmel|kragen|tasche|manschetten?|rückgängig|zurück|ich|nicht|wie|was|welche[rs]?|hör|auf|jetzt|noch|mit|ohne|aus|ein|eine|einen|kleid|hemd|hose|rock|jacke|mantel|farbe|stoff|länger|kürzer|zeig|mir|bist|gib|neu|zeichne|grün|rot|blau|schwarz|weiß|gelb|grau|streifen|karo|punkte|fabrikpaket|danke|hallo|ja|nein)\b/giu;
const ES = /\b(haz|hazlo|hazla|pon|ponle|el|la|los|las|y|de|del|con|sin|mangas?|cuello|bolsillo|puños?|talla|qué|que|cómo|como|cuál|deshacer|deshaz|más|menos|es|está|un|una|vestido|camisa|pantalón|pantalones|falda|chaqueta|abrigo|color|tela|rojo|roja|rojas|azul|verde|negro|negra|blanco|blanca|amarillo|gris|rayas|cuadros|lunares|gracias|hola|sí|deja|escuchar|dibuja|nuevo|nueva)\b/giu;

// Portuguese: words that are not also Spanish (the two share many: camisa, vestido, mangas, para, com/con...).
const PT = /\b(faz|faça|fazer|deixa|deixe|coloca|coloque|põe|ponha|muda|mude|gola|bolso|tamanho|desfazer|desfaz|desfaça|obrigad[oa]|olá|não|você|vermelh[oa]s?|pret[oa]s?|branc[oa]s?|cinza|amarel[oa]s?|listras|xadrez|bolinhas|calças?|saia|casaco|jaqueta|com|sem|também|isso|essa|esse|este|esta|do|da|dos|das|no|na|nos|nas|em|é|mais|ouvir|escutar|pare|chega|tchau|desenho|desenha|pacote|fábrica|peito|costas|abelha|tecido|qual|quê|o|os|uma|um)\b/giu;

/** Best guess of the language of `text`; `fallback` when there are no clues (e.g. "size L"). */
export function detectLang(text: string, fallback: Lang = "en"): Lang {
  const t = text.toLowerCase();
  const de = (t.match(DE) ?? []).length + (/[äöüß]/.test(t) ? 2 : 0);
  let es = (t.match(ES) ?? []).length + (/[ñ¿¡]/.test(t) ? 2 : 0);
  const pt = (t.match(PT) ?? []).length + (/[ãõç]|[âêô]/.test(t) ? 2 : 0);
  if (/[áéíóú]/.test(t) && !/[ãõçâêô]/.test(t)) es += 1;
  // English words that look like ours: "die" (dye), "die" is rare in commands; "es"/"de" appear in names.
  const en = (t.match(/\b(the|make|it|and|is|what|which|please|sleeves?|collar|pocket|size|undo|put|on|add|remove|longer|shorter|stop|listening|show|me|how|color|colour|fabric|stripes|red|blue|green|black|white|navy|yes|no|thanks|hello|now|with|shirt|dress|trousers|pants|skirt|coat|jacket|hoodie|wool|linen|cotton|silk|denim|leather|lapels?|length|waisted|wide|leg|light|dark|striped|oxford|poplin|short|long|sleeveless|button|down|pleated|double|breasted|peak|wrap|neck|midi|maxi|mini|flowy|summer|wedding|for|something|add|bee|chest)\b/g) ?? []).length;
  const scores: [Lang, number][] = [["de", de], ["es", es], ["pt", pt]];
  if (scores.every(([, n]) => n === 0)) return en > 0 ? "en" : fallback;
  const best = Math.max(...scores.map(([, n]) => n));
  if (en > best) return "en";
  const top = scores.filter(([, n]) => n === best).map(([l]) => l);
  if (top.length === 1) return top[0];
  return top.includes(fallback) ? fallback : en >= best ? "en" : top[0];
}
