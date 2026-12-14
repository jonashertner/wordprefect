export class WpdFormatError extends Error {
	constructor(message) {
		super(message);
		this.name = "WpdFormatError";
	}
}
const BITS_PER_BYTE = 8;
const BYTE_1_PLACE_VALUE = 256;
const BYTE_2_PLACE_VALUE = 65536;
const BYTE_3_PLACE_VALUE = 16777216;
const BYTE_1_OFFSET = 1;
const BYTE_2_OFFSET = 2;
const BYTE_3_OFFSET = 3;
function byteAt(bytes, offset) {
	const value = bytes[offset];
	if (value === void 0) throw new WpdFormatError(`Byte read at offset ${offset} is past the end of a ${bytes.length}-byte file.`);
	return value;
}
function uint16At(bytes, offset) {
	return byteAt(bytes, offset) | byteAt(bytes, offset + BYTE_1_OFFSET) << BITS_PER_BYTE;
}
function uint32At(bytes, offset) {
	return byteAt(bytes, offset) + byteAt(bytes, offset + BYTE_1_OFFSET) * BYTE_1_PLACE_VALUE + byteAt(bytes, offset + BYTE_2_OFFSET) * BYTE_2_PLACE_VALUE + byteAt(bytes, offset + BYTE_3_OFFSET) * BYTE_3_PLACE_VALUE;
}
function sliceAt(bytes, offset, length) {
	if (offset < 0 || length < 0 || offset + length > bytes.length) throw new WpdFormatError(`A ${length}-byte read at offset ${offset} does not fit inside a ${bytes.length}-byte file.`);
	return bytes.subarray(offset, offset + length);
}
export { byteAt, sliceAt, uint16At, uint32At };
