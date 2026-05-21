const fs = require('fs');
const crypto = require('crypto');
const parser = require('./dist-test/parser.js'); // Wait, we can't easily require TS files in Node without ts-node or transpiling.

// Instead, let's run tsc to compile parser.ts and then run the test.
