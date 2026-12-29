/**
 * Names and stock phrases that hold a digit but state no figure: "1:1s", "WCAG 2.1", "React 19", "SOC 2", "24/7", "3D",
 * "Tier 1". Recruiter Analysis reads past them when it asks whether a line has a number (#1445, #1653, #1999, #2667, #2810),
 * and the honesty check reads past them when it lists numbers a draft added (#2853).
 */

// A meeting, not a scale: "1:1s", "1-on-1s", "one-on-one coaching" say nothing about size or result (#1445).
const ONE_ON_ONE = /(?<![\w:])(?:1|one)(?:\s*:\s*|-on-|\s+on\s+)(?:1|one)(?:['’]?s)?(?![\w:])/gi;
// A version, not a scale either: "WCAG 2.1", "React 18", "Section 508", "COVID-19" (#1653).
const VERSION =
  /\b(?:wcag|aria|section|react|angular|vue|next(?:\.js)?|node(?:\.js)?|ios|ipados|android|macos|windows|python|java|php|ruby|rails|swift|kotlin|html|css|es|ecmascript|http|oauth|web|industry|covid|typescript|bootstrap|webpack|vite|tailwind(?:\s?css)?|unity|unreal(?:\s+engine)?|material(?:\s+design)?|postgres(?:ql)?|google\s+analytics)[\s-]?v?\d+(?:\.\d+)*\b(?!\s*[%+x×]|\s*[kmb]\b)|\bv\d+(?:\.\d+)*\b/gi;
// Tools and standards named with a number (#2810): "Microsoft 365", "Office 365", "Dynamics 365", ".NET 8", "C# 12", "SOC 2",
// "ISO 27001", "ISO/IEC 27001:2022". A percent, multiplier or unit right after is still scale.
// Also "2FA", "1Password", "401(k)", "403(b)", "S/4HANA", "PCI DSS 4.0", "GPT-4", "GPT-4o", "H.264", "iPhone 15" (#3001).
const TOOL_NUMBER =
  /(?:\b(?:microsoft|office|dynamics)\s+365|(?<![\w.])\.net\s?\d+(?:\.\d+)?|\bc#\s?\d+|\bsoc\s?[123]|\biso(?:\/iec)?\s?\d{3,5}(?:-\d+)?(?::\d{4})?|\b2fa\b|\b1password\b|\b40[13]\s?\([kb]\)|\bs\/4\s?hana\b|\bpci(?:[\s-]dss)?\s?v?\d(?:\.\d+)*|\bgpt-?\d(?:\.\d+)?(?:o\b)?|\bh\.26[45]\b|\biphone\s?\d{1,2}(?:\s?(?:pro(?:\s?max)?|plus|mini))?\b)(?!\w|[.,]\d|\s*[%+x×]|\s*[kmb]\b)/gi;
// Stock phrases, not a scale: "0-to-1", "0→1", "zero to one", "24/7", "360-degree", "360 feedback" (#1999). "From 0 to 1M users"
// and "360 accounts" still are. "1st-party", "3rd-party", "Fortune 500" and "9-to-5" too (#3002); "Ranked 1st" and "500 clients" still are.
const STOCK =
  /(?<![\w.])(?:0|zero)(?:\s*(?:-|–|→|->)\s*|\s*-?to-?\s*)(?:1|one)(?![\w%]|[.,]\d|-\w)|(?<![\w./])24\s*[/x×]\s*7(?:\s*\/\s*365)?(?![\w./])|\b360(?:\s*°|[\s-]?degrees?)(?!\w)|\b360[\s-]+(?:view|feedback|reviews?)\b|\b(?:1st|3rd)[\s-]party\b|\bfortune\s+(?:50|100|500|1000)\b(?!\s*[%+x×]|\s*[kmb]\b|[.,]\d)|(?<![\w.])9-to-5(?![\w%]|[.,]\d)/gi;
// A name with a digit in it, not a scale either: "3D", "5G", "K-12", "Tier 1", "Phase 2", "Level 5", "the 2.0 relaunch" (#2667), "Title 1" (#3002).
// A percent, multiplier or unit right after it is still scale, and other numbers in the line still count: "Cut Tier 1 tickets
// by 30%".
// "3D" and "5G" only in capitals: "cut lead time to 2d" is two days.
const NAMED_CAPS = /\b[1-9]D\b|\b[2-6]G\b/g;
const NAMED =
  /\bK-12\b|\b(?:tier|phase|level|stage|round|wave|grade|gen|generation|release|sprint|pillar|title)\s*[-#]?\d+\b(?!\s*[%+x×]|\s*[kmb]\b|[.,]\d)|(?<=\bthe\s)\d+\.0\b(?!\s*[%+x×]|\s*[kmb]\b)/gi;

/** The text with every name and stock phrase above blanked out; the numbers around them stay. */
export const blankNamedNumbers = (s: string) =>
  s.replace(STOCK, " ").replace(ONE_ON_ONE, " ").replace(VERSION, " ").replace(TOOL_NUMBER, " ").replace(NAMED_CAPS, " ").replace(NAMED, " ");
