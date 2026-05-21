# NDS Text Editor 2

A powerful text editor for Nintendo DS games built with React, Vite, and Electron.

## Features

- Modern, fast web-based UI built with React and Vite.
- Packaged as a standalone desktop application using Electron.
- Handles NDS text formats.

## How to use

Download the `.exe` file from the [Releases](../../releases) tab and run it. No installation required.

## Development Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the development server (Web):
   ```bash
   npm run dev
   ```
3. Start the Electron app in development mode:
   ```bash
   npm run start:electron
   ```

## Building

To build the executable for Windows:

```bash
npm run build:exe
```

The built executable will be located in the `dist_electron` directory.
