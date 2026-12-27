const US_WORDS = /\b(united states|usa|u\.s\.a?\.?|us|nationwide|nyc|sf|bay area|silicon valley)\b/i;
const STATE_CODES = /(?:,|-|\s|^)\s*(A[LKZR]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])(?=$|[\s,;/)-])/;
const STATE_NAMES = /\b(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|district of columbia)\b/i;
const US_CITIES = /\b(san francisco|san jose|san diego|los angeles|palo alto|mountain view|sunnyvale|santa clara|cupertino|menlo park|redwood city|fremont|seattle|bellevue|redmond|boston|cambridge, ma|chicago|austin|dallas|houston|denver|boulder|atlanta|philadelphia|pittsburgh|phoenix|miami|detroit|brooklyn|manhattan|arlington|raleigh|durham)\b/i;
const ELSEWHERE = /\b(canada|ontario|quebec|british columbia|alberta|toronto|vancouver|montreal|ottawa|waterloo|calgary|mexico|brazil|argentina|colombia|chile|costa rica|united kingdom|uk|england|scotland|london|manchester|edinburgh|bristol|ireland|dublin|france|paris|germany|berlin|munich|münchen|hamburg|netherlands|amsterdam|eindhoven|belgium|spain|madrid|barcelona|portugal|lisbon|italy|milan|switzerland|zurich|zürich|geneva|austria|vienna|sweden|stockholm|norway|oslo|denmark|copenhagen|finland|helsinki|poland|warsaw|krakow|czech\w*|prague|croatia|slovakia|slovenia|luxembourg|iceland|malta|cyprus|georgia, tbilisi|armenia|kazakhstan|peru|uruguay|ecuador|puerto vallarta|morocco|ghana|sri lanka|nepal|cambodia|romania|bucharest|hungary|budapest|bulgaria|greece|athens|serbia|belgrade|ukraine|estonia|latvia|lithuania|turkey|istanbul|israel|tel aviv|egypt|cairo|uae|united arab emirates|dubai|abu dhabi|saudi arabia|india|bengaluru|bangalore|hyderabad|pune|mumbai|delhi|gurgaon|gurugram|noida|chennai|pakistan|bangladesh|china|beijing|shanghai|shenzhen|hong kong|taiwan|taipei|hsinchu|japan|tokyo|korea|seoul|singapore|malaysia|penang|kuala lumpur|thailand|bangkok|vietnam|hanoi|ho chi minh|philippines|manila|indonesia|jakarta|australia|sydney|melbourne|brisbane|new zealand|auckland|south africa|nigeria|kenya|emea|apac|latam|europe)\b/i;

/** true: in the US. false: clearly somewhere else. null: can't tell. */
export function isUS(location: string): boolean | null {
  const s = location.trim();
  if (!s) return null;
  if (US_WORDS.test(s)) return true;
  if (/\bnew mexico\b/i.test(s)) return true;
  if (ELSEWHERE.test(s)) return false;
  if (STATE_NAMES.test(s) || STATE_CODES.test(s) || US_CITIES.test(s)) return true;
  return null;
}

/** A job counts as US if any of its locations is, and is dropped only if all are elsewhere. */
export function jobInUS(locations: string[]): boolean | null {
  const results = locations.map(isUS);
  if (results.includes(true)) return true;
  if (results.length === 0 || results.includes(null)) return null;
  return false;
}
