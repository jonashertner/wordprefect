const EOL_MAPPINGS = [
	"ignore",
	"space",
	"space",
	"space",
	"hardReturn",
	"hardReturn",
	"hardReturn",
	"hardEndOfColumn",
	"hardEndOfColumn",
	"hardEndOfPage",
	"tableCell",
	"tableRow",
	"tableRow",
	"tableRow",
	"hardTableRow",
	"hardTableRow",
	"hardTableRow",
	"tableOff",
	"tableOff",
	"tableOff",
	"space",
	"space",
	"space",
	"hardReturn",
	"hardReturn",
	"hardReturn",
	"hardEndOfColumn",
	"hardEndOfColumn",
	"hardEndOfPage"
];
const EOL_GROUP = 208;
const FIRST_SINGLE_BYTE_EOL = 180;
const LAST_SINGLE_BYTE_EOL = 207;
function eolMappingForSubfunction(subfunction) {
	return EOL_MAPPINGS[subfunction];
}
function subfunctionForSingleByteEol(code) {
	return 208 - code;
}
function isSingleByteEol(code) {
	return code >= 180 && code <= 207;
}
export { EOL_GROUP, FIRST_SINGLE_BYTE_EOL, LAST_SINGLE_BYTE_EOL, eolMappingForSubfunction, isSingleByteEol, subfunctionForSingleByteEol };
