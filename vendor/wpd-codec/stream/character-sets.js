import { ARABIC_13, ARABIC_SCRIPT_14 } from "./character-sets-13-14.js";
import { BOX_DRAWING_3, MULTINATIONAL_1, MULTINATIONAL_1_SEQUENCES, PHONETIC_2, TYPOGRAPHIC_4 } from "./character-sets-1-4.js";
import { CYRILLIC_10, GREEK_8, HEBREW_9, JAPANESE_11 } from "./character-sets-8-11.js";
import { TIBETAN_12, TIBETAN_12_SEQUENCES } from "./character-sets-12.js";
import { ICONIC_5, MATH_SCIENTIFIC_6, MATH_SCIENTIFIC_EXTENDED_7 } from "./character-sets-5-7.js";
function buildCharacterSet(table, sequences) {
	const map = new Map();
	table.forEach((codePoint, characterNumber) => {
		if (codePoint !== 0) map.set(characterNumber, String.fromCodePoint(codePoint));
	});
	if (sequences !== void 0) for (const [characterNumber, codePoints] of sequences) map.set(characterNumber, codePoints.map((point) => String.fromCodePoint(point)).join(""));
	return map;
}
const WP6_CHARACTER_SETS = new Map([
	[1, buildCharacterSet(MULTINATIONAL_1, MULTINATIONAL_1_SEQUENCES)],
	[2, buildCharacterSet(PHONETIC_2)],
	[3, buildCharacterSet(BOX_DRAWING_3)],
	[4, buildCharacterSet(TYPOGRAPHIC_4)],
	[5, buildCharacterSet(ICONIC_5)],
	[6, buildCharacterSet(MATH_SCIENTIFIC_6)],
	[7, buildCharacterSet(MATH_SCIENTIFIC_EXTENDED_7)],
	[8, buildCharacterSet(GREEK_8)],
	[9, buildCharacterSet(HEBREW_9)],
	[10, buildCharacterSet(CYRILLIC_10)],
	[11, buildCharacterSet(JAPANESE_11)],
	[12, buildCharacterSet(TIBETAN_12, TIBETAN_12_SEQUENCES)],
	[13, buildCharacterSet(ARABIC_13)],
	[14, buildCharacterSet(ARABIC_SCRIPT_14)]
]);
export { WP6_CHARACTER_SETS };
