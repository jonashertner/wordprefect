import { WpdFormatError, byteAt, sliceAt, uint16At } from "../view.js";
const HEX_RADIX = 16;
const VARIABLE_FUNCTION_FLAGS_OFFSET = 4;
const VARIABLE_FUNCTION_HEADER_SIZE = 5;
const PREFIX_DATA_FLAG = 128;
const TRAILING_SIZE_OFFSET = 3;
const FIRST_SINGLE_BYTE_FUNCTION = 128;
const FIRST_VARIABLE_FUNCTION = 208;
const FIRST_FIXED_FUNCTION = 240;
const FIXED_FUNCTION_TWO_PAYLOAD_BYTE_SIZE = 4;
const FIXED_FUNCTION_THREE_PAYLOAD_BYTE_SIZE = 5;
const FIXED_FUNCTION_ONE_PAYLOAD_BYTE_SIZE = 3;
const FIXED_FUNCTION_FOUR_PAYLOAD_BYTE_SIZE = 6;
const FIXED_FUNCTION_SIX_PAYLOAD_BYTE_SIZE = 8;
const FIXED_FUNCTION_SIZES = [
	FIXED_FUNCTION_TWO_PAYLOAD_BYTE_SIZE,
	FIXED_FUNCTION_THREE_PAYLOAD_BYTE_SIZE,
	FIXED_FUNCTION_ONE_PAYLOAD_BYTE_SIZE,
	FIXED_FUNCTION_ONE_PAYLOAD_BYTE_SIZE,
	FIXED_FUNCTION_ONE_PAYLOAD_BYTE_SIZE,
	FIXED_FUNCTION_ONE_PAYLOAD_BYTE_SIZE,
	FIXED_FUNCTION_TWO_PAYLOAD_BYTE_SIZE,
	FIXED_FUNCTION_TWO_PAYLOAD_BYTE_SIZE,
	FIXED_FUNCTION_TWO_PAYLOAD_BYTE_SIZE,
	FIXED_FUNCTION_THREE_PAYLOAD_BYTE_SIZE,
	FIXED_FUNCTION_THREE_PAYLOAD_BYTE_SIZE,
	FIXED_FUNCTION_FOUR_PAYLOAD_BYTE_SIZE,
	FIXED_FUNCTION_FOUR_PAYLOAD_BYTE_SIZE,
	FIXED_FUNCTION_SIX_PAYLOAD_BYTE_SIZE,
	FIXED_FUNCTION_SIX_PAYLOAD_BYTE_SIZE
];
const MIN_VARIABLE_FUNCTION_SIZE = 10;
const VARIABLE_FUNCTION_TRAILER_SIZE = 3;
function readVariableFunction(bytes, offset, limit) {
	const group = byteAt(bytes, offset);
	const subgroup = byteAt(bytes, offset + 1);
	const size = uint16At(bytes, offset + 2);
	const flags = byteAt(bytes, offset + VARIABLE_FUNCTION_FLAGS_OFFSET);
	if (size < MIN_VARIABLE_FUNCTION_SIZE) throw new WpdFormatError(`The variable-length function 0x${group.toString(HEX_RADIX).toUpperCase()} at offset ${offset} declares a size of ${size}, below the ${MIN_VARIABLE_FUNCTION_SIZE} bytes its own gates and fields occupy.`);
	const end = offset + size;
	if (end > limit) throw new WpdFormatError(`The variable-length function 0x${group.toString(HEX_RADIX).toUpperCase()} at offset ${offset} declares a size of ${size}, which runs past the end of the document area at offset ${limit}.`);
	let cursor = offset + VARIABLE_FUNCTION_HEADER_SIZE;

	if ((flags & PREFIX_DATA_FLAG) !== 0) {
		const prefixIdCount = byteAt(bytes, cursor);
		cursor += 1 + 2 * prefixIdCount;
		if (cursor + 2 > end - VARIABLE_FUNCTION_TRAILER_SIZE) {
			throw new WpdFormatError("Invalid WordPerfect prefix ID count.");
		}
	}
	const nonDeletableSize = uint16At(bytes, cursor);
	cursor += 2;
	const availableForData = end - VARIABLE_FUNCTION_TRAILER_SIZE - cursor;
	if (nonDeletableSize > availableForData) throw new WpdFormatError(`The variable-length function 0x${group.toString(HEX_RADIX).toUpperCase()} subgroup ${subgroup} at offset ${offset} declares ${nonDeletableSize} bytes of non-deletable data, but only ${availableForData} remain inside its own ${size}-byte extent.`);
	const nonDeletable = sliceAt(bytes, cursor, nonDeletableSize);
	const trailingSize = uint16At(bytes, end - TRAILING_SIZE_OFFSET);
	if (trailingSize !== size) throw new WpdFormatError(`The variable-length function 0x${group.toString(HEX_RADIX).toUpperCase()} at offset ${offset} opens with size ${size} but closes with size ${trailingSize}.`);
	const endGate = byteAt(bytes, end - 1);
	if (endGate !== group) throw new WpdFormatError(`The variable-length function at offset ${offset} opens with gate 0x${group.toString(HEX_RADIX).toUpperCase()} but closes with 0x${endGate.toString(HEX_RADIX).toUpperCase()}.`);
	return {
		token: {
			kind: "variableFunction",
			group,
			subgroup,
			size,
			flags,
			nonDeletable
		},
		nextOffset: end
	};
}
function readFixedFunction(bytes, offset, limit) {
	const code = byteAt(bytes, offset);
	const size = FIXED_FUNCTION_SIZES[code - FIRST_FIXED_FUNCTION];
	if (size === void 0) throw new WpdFormatError(`Function code 0x${code.toString(HEX_RADIX).toUpperCase()} at offset ${offset} cannot appear in a document: -1 is reserved and has no assigned size.`);
	const end = offset + size;
	if (end > limit) throw new WpdFormatError(`The ${size}-byte fixed-length function 0x${code.toString(HEX_RADIX).toUpperCase()} at offset ${offset} runs past the end of the document area at offset ${limit}.`);
	const endGate = byteAt(bytes, end - 1);
	if (endGate !== code) throw new WpdFormatError(`The fixed-length function at offset ${offset} opens with gate 0x${code.toString(HEX_RADIX).toUpperCase()} but closes with 0x${endGate.toString(HEX_RADIX).toUpperCase()}.`);
	return {
		token: {
			kind: "fixedFunction",
			code,
			data: sliceAt(bytes, offset + 1, size - 2)
		},
		nextOffset: end
	};
}

// Stream one token at a time. A long document must not turn into an array
// of millions of objects before the first visible paragraph is produced.
export function* tokeniseDocumentArea(bytes, offset, limit) {
	while (offset < limit) {
		const byte = byteAt(bytes, offset);
		if (byte < FIRST_SINGLE_BYTE_FUNCTION) {
			if (byte) yield { kind: "character", byte };
			offset++;
		} else if (byte < FIRST_VARIABLE_FUNCTION) {
			yield { kind: "singleByteFunction", code: byte };
			offset++;
		} else {
			const reader = byte < FIRST_FIXED_FUNCTION ? readVariableFunction : readFixedFunction;
			const { token, nextOffset } = reader(bytes, offset, limit);
			yield token;
			offset = nextOffset;
		}
	}
}
