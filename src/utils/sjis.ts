import encoding from 'encoding-japanese';

export function decodeSjis(buffer: Uint8Array): string {
    return encoding.convert(buffer, { to: 'UNICODE', from: 'SJIS', type: 'string' }) as string;
}

export function encodeSjis(text: string): Uint8Array {
    const arr = encoding.convert(text, { to: 'SJIS', from: 'UNICODE', type: 'array' }) as number[];
    return new Uint8Array(arr);
}

export function getSjisByteCount(text: string): number {
    if (!text) return 0;
    // Replace CRLF and CR with LF to match original C# logic: text.Replace("\r\n", "\n").Replace("\r", "\n")
    const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const arr = encoding.convert(normalized, { to: 'SJIS', from: 'UNICODE', type: 'array' }) as number[];
    return arr.length;
}

// Convert 4 bytes little endian to hex string
export function bytesToHexString(bytes: Uint8Array): string {
    return Array.from(bytes).map(b => b.toString(16).padStart(2, '0').toUpperCase()).join('');
}

export function hexStringToBytes(hex: string): Uint8Array {
    const bytes = [];
    for (let c = 0; c < hex.length; c += 2) {
        bytes.push(parseInt(hex.substr(c, 2), 16));
    }
    return new Uint8Array(bytes);
}
