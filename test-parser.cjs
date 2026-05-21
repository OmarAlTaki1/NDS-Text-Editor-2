const fs = require('fs');
const encoding = require('encoding-japanese');

function hexStringToBytes(hex) {
    const bytes = [];
    for (let c = 0; c < hex.length; c += 2)
        bytes.push(parseInt(hex.substr(c, 2), 16));
    return new Uint8Array(bytes);
}

function bytesToHexString(bytes) {
    return Array.from(bytes).map(b => b.toString(16).padStart(2, '0').toUpperCase()).join('');
}

function parseMsg(filePath) {
    const buffer = fs.readFileSync(filePath);
    const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    
    // Read offset1 at 0xC and offset2 at 0x14
    const offset1 = view.getInt32(0xC, true);
    const offset2 = view.getInt32(0x14, true);
    
    console.log(`MSG offset1: ${offset1}, offset2: ${offset2}`);
    
    const firstInBytes = new Uint8Array(buffer.buffer, buffer.byteOffset + offset1, offset2 - offset1 - 1);
    const firstValue = encoding.convert(firstInBytes, { to: 'UNICODE', from: 'SJIS', type: 'string' });
    
    console.log(`First text value: ${firstValue}`);
    
    // Convert whole file to string to split by null
    const wholeString = encoding.convert(buffer, { to: 'UNICODE', from: 'SJIS', type: 'string' });
    const strings = wholeString.split('\0');
    
    const headerString = strings[0] + '\0';
    const wantedRange = strings.indexOf(firstValue);
    
    const reps = strings.slice(0, wantedRange - 1);
    const rep = reps.join('\0');
    const repBytes = encoding.convert(rep, { to: 'SJIS', type: 'array' });
    
    const actualNumOfReps = Math.floor((repBytes.length + 2) / 8);
    console.log(`actualNumOfReps: ${actualNumOfReps}`);
    
    const textStrings = strings.slice(wantedRange);
    
    const rows = [];
    let currentOffset = 4; // skip 4 bytes
    
    for (let i = 0; i < actualNumOfReps; i++) {
        const pointerBytes = new Uint8Array(buffer.buffer, buffer.byteOffset + currentOffset, 4);
        const indexBytes = new Uint8Array(buffer.buffer, buffer.byteOffset + currentOffset + 4, 4);
        currentOffset += 8;
        
        rows.push({
            pointerHex: bytesToHexString(pointerBytes),
            indexHex: bytesToHexString(indexBytes),
            text: ''
        });
    }
    
    let counter = 0;
    for (let i = 0; i < rows.length; i++) {
        if (counter === 0) {
            counter++;
            continue;
        }
        if (rows[i].pointerHex !== "00000000") {
            rows[i].text = textStrings[counter - 1];
            counter++;
        }
    }
    rows[rows.length - 1].indexHex = "";
    
    console.log(`MSG Parsed: ${rows.length} rows`);
    return { rows, headerString };
}

function parseSbt(filePath) {
    const buffer = fs.readFileSync(filePath);
    const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    
    const headerBytes = new Uint8Array(buffer.buffer, buffer.byteOffset, 0x33D4);
    
    const offset1 = view.getInt32(0x33D4, true) + 0x67A0;
    const offset2 = view.getInt32(0x33D8, true) + 0x67A0;
    
    console.log(`SBT offset1: ${offset1}, offset2: ${offset2}`);
    
    const firstInBytes = new Uint8Array(buffer.buffer, buffer.byteOffset + offset1, offset2 - offset1 - 1);
    const firstValue = encoding.convert(firstInBytes, { to: 'UNICODE', from: 'SJIS', type: 'string' });
    
    console.log(`First text value: ${firstValue}`);
    
    const wholeString = encoding.convert(buffer, { to: 'UNICODE', from: 'SJIS', type: 'string' });
    const strings = wholeString.split('\0');
    
    const wantedRange = strings.indexOf(firstValue);
    
    const textStrings = strings.slice(wantedRange);
    
    const rows = [];
    let currentOffset = 0x33D4; // skip header
    
    for (let i = 0; i < 0xCF3; i++) {
        const pointerBytes = new Uint8Array(buffer.buffer, buffer.byteOffset + currentOffset, 4);
        currentOffset += 4;
        
        rows.push({
            pointerHex: bytesToHexString(pointerBytes),
            indexHex: '',
            text: ''
        });
    }
    
    let counter = 0;
    for (let i = 0; i < rows.length; i++) {
        rows[i].text = textStrings[counter];
        counter++;
    }
    rows[rows.length - 1].indexHex = "";
    
    console.log(`SBT Parsed: ${rows.length} rows`);
    return { rows, headerBytes };
}

try {
    parseMsg('../samples/0060_TEXT_SYS_CUSTOMIZE.msg');
    parseSbt('../samples/020226WIP.sbt');
} catch (e) {
    console.error(e);
}
