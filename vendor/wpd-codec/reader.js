// Read-only subset of wpd-codec 5.1.28. See FORK.md and LICENSE.
import { WpdFormatError, uint16At, uint32At } from "./view.js";
import { tokeniseDocumentArea } from "./stream/tokenise.js";

const WPD_SIGNATURE = [0xff, 0x57, 0x50, 0x43];
const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const HEADER_SIZE = 512;
const INDEX_RECORD_SIZE = 14;

// We never expand packet content, including embedded objects and metadata.
// Still check each reference before trusting the start of the body.
function checkIndex(bytes, start) {
	const index = uint16At(bytes, 14);
	if (index < HEADER_SIZE || index + INDEX_RECORD_SIZE > start || bytes[index] !== 2) {
		throw new WpdFormatError("Invalid WordPerfect index header.");
	}
	const count = uint16At(bytes, index + 2);
	const packetStart = index + count * INDEX_RECORD_SIZE;
	if (count < 1 || packetStart > start) throw new WpdFormatError("Invalid WordPerfect index length.");
	for (let pos = index + INDEX_RECORD_SIZE; pos < packetStart; pos += INDEX_RECORD_SIZE) {
		if (!bytes[pos + 1]) continue; // Unused
		const size = uint32At(bytes, pos + 6);
		const offset = uint32At(bytes, pos + 10);
		if (size && (offset < packetStart || offset + size > start)) {
			throw new WpdFormatError("A WordPerfect prefix packet lies outside the prefix.");
		}
	}
}

export function bodyTokens(bytes) {
	if (!(bytes instanceof Uint8Array)) throw new TypeError("Expected WordPerfect file bytes.");
	if (bytes.length > 10 * 1024 * 1024) throw new WpdFormatError("WordPerfect import supports files up to 10 MiB.");
	if (OLE_SIGNATURE.every((b, i) => bytes[i] === b)) {
		throw new WpdFormatError("Compound (OLE) WordPerfect files need conversion to DOCX or plain text first.");
	}
	if (!WPD_SIGNATURE.every((b, i) => bytes[i] === b)) {
		throw new WpdFormatError("This file has no WordPerfect signature.");
	}
	if (bytes.length < 16) throw new WpdFormatError("The WordPerfect header is incomplete.");
	if (uint16At(bytes, 12)) throw new WpdFormatError("Encrypted WordPerfect files cannot be imported.");
	if (bytes[8] !== 1 || ![10, 36].includes(bytes[9]) || bytes[10] !== 2) {
		throw new WpdFormatError("Only WordPerfect 6.x through X6 document streams are supported.");
	}
	const start = uint32At(bytes, 4);
	const end = uint32At(bytes, 20) || bytes.length;
	if (start < HEADER_SIZE || start > end || end > bytes.length) {
		throw new WpdFormatError("The WordPerfect document is truncated or has invalid body offsets.");
	}
	checkIndex(bytes, start);
	return tokeniseDocumentArea(bytes, start, end);
}
