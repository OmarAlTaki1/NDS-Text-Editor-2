import { decodeSjis, encodeSjis, getSjisByteCount, bytesToHexString, hexStringToBytes } from './sjis';

export interface RowData {
    pointerHex: string;
    indexHex: string;
    originalText: string;
    text: string;
    translationAid?: string;
    // We store the absolute index of this row so we know which rows to shift
    index: number;
}

export interface ParsedFile {
    type: 'msg' | 'sbt';
    originalFileName: string;
    headerBytes: Uint8Array;
    paddingBytes?: Uint8Array;
    rows: RowData[];
}

export async function parseFile(file: File): Promise<ParsedFile> {
    const buffer = await file.arrayBuffer();
    const ext = file.name.split('.').pop()?.toLowerCase();
    
    if (ext === 'msg') {
        return parseMsg(buffer, file.name);
    } else if (ext === 'sbt') {
        return parseSbt(buffer, file.name);
    } else {
        throw new Error("Unsupported file extension. Only .msg and .sbt are supported.");
    }
}

function parseMsg(buffer: ArrayBuffer, fileName: string): ParsedFile {
    const view = new DataView(buffer);
    
    const offset1 = view.getInt32(0xC, true);
    const offset2 = view.getInt32(0x14, true);
    
    const firstInBytes = new Uint8Array(buffer, offset1, offset2 - offset1 - 1);
    const firstValue = decodeSjis(firstInBytes);
    
    const wholeString = decodeSjis(new Uint8Array(buffer));
    const strings = wholeString.split('\0');
    
    const wantedRange = strings.indexOf(firstValue);
    if (wantedRange === -1) {
        throw new Error("Invalid MSG file: Could not find the first text value boundary.");
    }
    
    const reps = strings.slice(0, wantedRange - 1);
    const rep = reps.join('\0');
    const repBytes = encodeSjis(rep);
    const actualNumOfReps = Math.floor((repBytes.length + 2) / 8);
    
    const textStrings = strings.slice(wantedRange);
    
    // The MSG header is exactly 4 bytes
    const headerBytes = new Uint8Array(buffer, 0, 4);
    const endOfPointers = 4 + actualNumOfReps * 8;
    const paddingBytes = new Uint8Array(buffer, endOfPointers, offset1 - endOfPointers);
    
    const rows: RowData[] = [];
    let currentOffset = 4;
    
    for (let i = 0; i < actualNumOfReps; i++) {
        const pointerBytes = new Uint8Array(buffer, currentOffset, 4);
        const indexBytes = new Uint8Array(buffer, currentOffset + 4, 4);
        currentOffset += 8;
        
        rows.push({
            pointerHex: bytesToHexString(pointerBytes),
            indexHex: bytesToHexString(indexBytes),
            originalText: '',
            text: '',
            index: i
        });
    }
    
    let counter = 0;
    for (let i = 0; i < rows.length; i++) {
        if (counter === 0) {
            counter++;
            continue;
        }
        if (rows[i].pointerHex !== "00000000") {
            rows[i].originalText = textStrings[counter - 1] || '';
            rows[i].text = textStrings[counter - 1] || '';
            counter++;
        }
    }
    
    if (rows.length > 0) {
        rows[rows.length - 1].indexHex = "";
    }
    
    return {
        type: 'msg',
        originalFileName: fileName,
        headerBytes,
        paddingBytes,
        rows
    };
}

function parseSbt(buffer: ArrayBuffer, fileName: string): ParsedFile {
    const view = new DataView(buffer);
    
    const headerSize = 0x33D4;
    const headerBytes = new Uint8Array(buffer, 0, headerSize);
    
    const offset1 = view.getInt32(0x33D4, true) + 0x67A0;
    const offset2 = view.getInt32(0x33D8, true) + 0x67A0;
    
    const firstInBytes = new Uint8Array(buffer, offset1, offset2 - offset1 - 1);
    const firstValue = decodeSjis(firstInBytes);
    
    const wholeString = decodeSjis(new Uint8Array(buffer));
    const strings = wholeString.split('\0');
    
    const wantedRange = strings.indexOf(firstValue);
    if (wantedRange === -1) {
        throw new Error("Invalid SBT file: Could not find the first text value boundary.");
    }
    
    const textStrings = strings.slice(wantedRange);
    
    const endOfPointers = 0x67A0;
    const paddingBytes = new Uint8Array(buffer, endOfPointers, offset1 - endOfPointers);
    
    const rows: RowData[] = [];
    let currentOffset = headerSize;
    
    for (let i = 0; i < 0xCF3; i++) {
        const pointerBytes = new Uint8Array(buffer, currentOffset, 4);
        currentOffset += 4;
        
        rows.push({
            pointerHex: bytesToHexString(pointerBytes),
            indexHex: '',
            originalText: '',
            text: '',
            index: i
        });
    }
    
    let counter = 0;
    for (let i = 0; i < rows.length; i++) {
        rows[i].originalText = textStrings[counter] || '';
        rows[i].text = textStrings[counter] || '';
        counter++;
    }
    
    if (rows.length > 0) {
        rows[rows.length - 1].indexHex = "";
    }
    
    return {
        type: 'sbt',
        originalFileName: fileName,
        headerBytes,
        paddingBytes,
        rows
    };
}

export function AddToLittleEndian(hex: string, diff: number): string {
    // Split into chunks of 2
    const chunks = [];
    for (let i = 0; i < hex.length; i += 2) {
        chunks.push(hex.substring(i, i + 2));
    }
    // Reverse to get big endian string
    const bigEndian = chunks.slice().reverse().join('');
    // Parse as int
    let pointerInt = parseInt(bigEndian, 16);
    // Add difference
    pointerInt += diff;
    // Format back to 8 hex chars
    let added = pointerInt.toString(16).toUpperCase().padStart(8, '0');
    // Ensure it doesn't exceed 8 chars if it wraps
    if (added.length > 8) added = added.substring(added.length - 8);
    
    // Reverse back to little endian
    const addedChunks = [];
    for (let i = 0; i < added.length; i += 2) {
        addedChunks.push(added.substring(i, i + 2));
    }
    return addedChunks.reverse().join('');
}

export function rebuildFile(parsed: ParsedFile): Uint8Array {
    // Calculate new pointers O(N) precisely replicating the WPF behavior
    let accumulatedDiff = 0;
    
    // We clone the rows to not mutate the UI state
    const processedRows = parsed.rows.map(r => ({ ...r }));
    
    for (let i = 0; i < processedRows.length; i++) {
        const row = processedRows[i];
        
        // 1. Add accumulated difference to current pointer BEFORE calculating this row's difference
        if (row.pointerHex !== "00000000") {
            row.pointerHex = AddToLittleEndian(row.pointerHex, accumulatedDiff);
        }
        
        // 2. Calculate the length difference for the current text change
        const oldLen = getSjisByteCount(row.originalText);
        const newLen = getSjisByteCount(row.text);
        const lengthDifference = newLen - oldLen;
        
        // Add to the running total for subsequent rows
        accumulatedDiff += lengthDifference;
    }
    
    // Now build the binary blob
    const chunks: Uint8Array[] = [];
    
    // 1. Header bytes
    chunks.push(parsed.headerBytes);
    
    // 2. Pointers and Indexes
    for (const row of processedRows) {
        chunks.push(hexStringToBytes(row.pointerHex));
        if (row.indexHex !== "") {
            chunks.push(hexStringToBytes(row.indexHex));
        }
    }
    
    // 2.5 Padding Bytes
    if (parsed.paddingBytes && parsed.paddingBytes.length > 0) {
        chunks.push(parsed.paddingBytes);
    }
    
    // 3. Texts
    for (const row of processedRows) {
        // According to WPF logic, if text is null/empty, it's skipped in saving?
        // Wait, WPF: `if (r.Text == null) continue;`
        // But for .msg it says `if (r.Text == null || r.Text == "") continue;`
        // Wait, if we just type an empty string, the pointer will still point to somewhere!
        // We will strictly mirror the C# logic.
        if (parsed.type === 'msg' && (row.text === null || row.text === "")) {
            continue;
        }
        if (parsed.type === 'sbt' && row.text === null) {
            continue;
        }
        
        // Replicate `text.Replace("\r\n", "\n")`
        const normalizedText = (row.text || '').replace(/\r\n/g, '\n');
        const textBytes = encodeSjis(normalizedText);
        chunks.push(textBytes);
        
        // Null terminator
        chunks.push(new Uint8Array([0]));
    }
    
    // Calculate total length
    const totalLength = chunks.reduce((acc, c) => acc + c.length, 0);
    const finalBuffer = new Uint8Array(totalLength);
    
    let offset = 0;
    for (const c of chunks) {
        finalBuffer.set(c, offset);
        offset += c.length;
    }
    
    return finalBuffer;
}
