const ATTRIBUTE_ON = 242;
const ATTRIBUTE_OFF = 243;
const ATTRIBUTE_IGNORE_BIT = 128;
const ATTRIBUTE_NUMBER_MASK = 63;
const WpdAttribute = {
	ExtraLarge: 0,
	VeryLarge: 1,
	Large: 2,
	SmallPrint: 3,
	FinePrint: 4,
	Superscript: 5,
	Subscript: 6,
	Outline: 7,
	Italics: 8,
	Shadow: 9,
	Redline: 10,
	DoubleUnderline: 11,
	Bold: 12,
	Strikeout: 13,
	Underline: 14,
	SmallCaps: 15,
	Blink: 16,
	ReverseVideo: 17
};
function decodeAttributeByte(payload) {
	return {
		attribute: payload & ATTRIBUTE_NUMBER_MASK,
		ignore: (payload & ATTRIBUTE_IGNORE_BIT) !== 0
	};
}
function runAttributesFrom(active) {
	return {
		bold: active.has(WpdAttribute.Bold),
		italic: active.has(WpdAttribute.Italics),
		underline: active.has(WpdAttribute.Underline) || active.has(WpdAttribute.DoubleUnderline),
		strike: active.has(WpdAttribute.Strikeout)
	};
}
export { ATTRIBUTE_OFF, ATTRIBUTE_ON, WpdAttribute, decodeAttributeByte, runAttributesFrom };
