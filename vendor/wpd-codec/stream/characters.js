import { WP6_CHARACTER_SETS } from "./character-sets.js";
const SINGLE_BYTE_SHORTHAND = new Map([
	[35, "å"],
	[34, "Å"],
	[37, "æ"],
	[36, "Æ"],
	[31, "ä"],
	[30, "Ä"],
	[27, "á"],
	[33, "à"],
	[29, "â"],
	[77, "ã"],
	[76, "Ã"],
	[39, "ç"],
	[38, "Ç"],
	[45, "ë"],
	[41, "é"],
	[40, "É"],
	[47, "è"],
	[43, "ê"],
	[49, "í"],
	[57, "ñ"],
	[56, "Ñ"],
	[81, "ø"],
	[80, "Ø"],
	[83, "õ"],
	[82, "Õ"],
	[63, "ö"],
	[62, "Ö"],
	[71, "ü"],
	[70, "Ü"],
	[67, "ú"],
	[73, "ù"],
	[23, "ß"]
].map(([, glyph], index) => [index + 1, glyph]));
const FIRST_ASCII_CHARACTER = 33;
const LAST_CHARACTER = 127;
function decodeAsciiSet(characterNumber) {
	const FIRST_ASCII_CHARACTER_NUMBER = 32;
	const LAST_ASCII_CHARACTER_NUMBER = 127;
	const isAsciiNumber = (candidate) => candidate >= FIRST_ASCII_CHARACTER_NUMBER && candidate <= LAST_ASCII_CHARACTER_NUMBER;
	if (!isAsciiNumber(characterNumber)) return;
	return String.fromCharCode(characterNumber);
}
function decodeWpCharacter(characterSet, characterNumber) {
	if (characterSet === 0) return decodeAsciiSet(characterNumber);
	return WP6_CHARACTER_SETS.get(characterSet)?.get(characterNumber);
}
function decodeSingleByteCharacter(byte) {
	const shorthand = SINGLE_BYTE_SHORTHAND.get(byte);
	if (shorthand !== void 0) return shorthand;
	if (byte >= FIRST_ASCII_CHARACTER && byte <= LAST_CHARACTER) return String.fromCharCode(byte);
}
export { decodeSingleByteCharacter, decodeWpCharacter };
