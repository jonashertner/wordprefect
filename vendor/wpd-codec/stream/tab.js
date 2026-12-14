const TAB_GROUP = 224;
const TAB_TYPE_SHIFT = 3;
const TAB_EFFECTS = new Map([
	[0, { kind: "tab" }],
	[1, { kind: "tab" }],
	[2, { kind: "tab" }],
	[4, { kind: "tab" }],
	[6, { kind: "tab" }],
	[7, { kind: "tab" }],
	[10, { kind: "tab" }],
	[18, { kind: "tab" }],
	[26, { kind: "tab" }],
	[8, {
		kind: "align",
		alignment: "center"
	}],
	[9, {
		kind: "align",
		alignment: "center"
	}],
	[16, {
		kind: "align",
		alignment: "right"
	}]
]);
function tabEffectFor(tabDefinition) {
	return TAB_EFFECTS.get(tabDefinition >> TAB_TYPE_SHIFT);
}
export { TAB_GROUP, tabEffectFor };
