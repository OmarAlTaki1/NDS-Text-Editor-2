import React, { useState, useRef, useTransition, useCallback, useEffect } from 'react';
import { UploadCloud, FileType, RefreshCw, Download, Save } from 'lucide-react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { parseFile, rebuildFile, AddToLittleEndian } from './utils/parser';
import { getSjisByteCount } from './utils/sjis';
import type { ParsedFile, RowData } from './utils/parser';

// --- Isolated Row Component ---
// We use React.memo to prevent re-rendering rows unless their specific data changes.
// We also keep local state for typing, so typing doesn't trigger global state updates.
const EditorRow = React.memo(({ index, style, data, onBlurUpdate, onChangeUpdate, onTranslationUpdate, measureRef }: any) => {
  const row: RowData = data[index];
  const [localText, setLocalText] = useState(row.text);
  const [isTranslating, setIsTranslating] = useState(false);
  const textAreaRef = useRef<HTMLTextAreaElement>(null);
  const translationRef = useRef<HTMLTextAreaElement>(null);

  // Sync if global data changes (e.g., when a different file is loaded)
  useEffect(() => {
    setLocalText(row.text);
  }, [row.text]);

  const adjustHeight = () => {
    if (textAreaRef.current) {
      textAreaRef.current.style.height = '80px';
      textAreaRef.current.style.height = `${Math.max(80, textAreaRef.current.scrollHeight)}px`;
    }
    if (translationRef.current) {
      translationRef.current.style.height = '80px';
      translationRef.current.style.height = `${Math.max(80, translationRef.current.scrollHeight)}px`;
    }
  };

  useEffect(() => {
    adjustHeight();
  }, [localText, row.translationAid]);

  const handleBlur = () => {
    if (localText !== row.originalText) {
      onBlurUpdate(index, localText);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setLocalText(val);
    onChangeUpdate(index, val);
  };

  const handleTranslate = async () => {
    if (!localText) return;
    setIsTranslating(true);
    try {
      const textToTranslate = localText.replace(/\r?\n|\r/g, ' ');
      const response = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=${encodeURIComponent(textToTranslate)}`);
      const data = await response.json();
      const translation = data[0].map((item: any) => item[0]).join('');
      onTranslationUpdate(index, translation);
    } catch (err) {
      console.error('Translation failed', err);
      alert('Translation failed. Please try again later.');
    } finally {
      setIsTranslating(false);
    }
  };

  return (
    <div style={style} ref={measureRef} data-index={index}>
      <div className="editor-row">
        <div className="pointer-box">
          <div className="pointer-label">Index</div>
          <input type="text" className="pointer-input" value={row.indexHex || "N/A"} readOnly title="Index Bytes (Hex)" />
          <div className="pointer-label" style={{ marginTop: '4px' }}>Pointer</div>
          <input type="text" className="pointer-input" value={row.pointerHex} readOnly title="Original Pointer (Hex)" />
          <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '4px', textAlign: 'center' }}>
            Row #{row.index + 1}
          </div>
        </div>
        
        <div className="text-input-container" style={{ display: 'flex', gap: '1rem', flex: 1 }}>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <div className="pointer-label">Original / Edited Text</div>
            <textarea 
              ref={textAreaRef}
              className="text-input" 
              value={localText || ''} 
              onChange={handleChange}
              onBlur={handleBlur}
              placeholder="Empty string"
              style={{ overflow: 'hidden' }}
            />
          </div>
          
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <div className="pointer-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Translation Aid (Not Exported)</span>
              <button 
                onClick={handleTranslate} 
                disabled={isTranslating || !localText}
                style={{ 
                  background: 'none', 
                  border: 'none', 
                  color: (isTranslating || !localText) ? 'var(--text-secondary)' : 'var(--accent)', 
                  cursor: (isTranslating || !localText) ? 'default' : 'pointer', 
                  fontSize: '0.7rem',
                  fontWeight: 'bold'
                }}
              >
                {isTranslating ? 'Translating...' : 'Translate to EN'}
              </button>
            </div>
            <textarea 
              ref={translationRef}
              className="text-input" 
              value={row.translationAid || ''} 
              onChange={(e) => onTranslationUpdate(index, e.target.value)}
              placeholder="Click 'Translate' or type translation here..."
              style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-primary)', overflow: 'hidden' }}
            />
          </div>
        </div>
      </div>
    </div>
  );
});

// --- Main App ---
function App() {
  const [file, setFile] = useState<File | null>(null);
  const [parsedData, setParsedData] = useState<ParsedFile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [lastEditedIndex, setLastEditedIndex] = useState(0);
  const [shouldScroll, setShouldScroll] = useState(false);

  const rowVirtualizer = useVirtualizer({
    count: parsedData ? parsedData.rows.length : 0,
    getScrollElement: () => containerRef.current,
    estimateSize: () => 100,
  });

  const handleFileDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFile(e.target.files[0]);
    }
  };

  const processFile = async (selectedFile: File) => {
    setLoading(true);
    setError(null);
    try {
      if (selectedFile.name.endsWith('.nteproj')) {
        const text = await selectedFile.text();
        const proj = JSON.parse(text);
        proj.headerBytes = new Uint8Array(proj.headerBytes);
        if (proj.paddingBytes) proj.paddingBytes = new Uint8Array(proj.paddingBytes);
        setFile(selectedFile);
        setParsedData(proj);
        setLastEditedIndex(proj.lastEditedIndex || 0);
        setShouldScroll(true);
      } else {
        const parsed = await parseFile(selectedFile);
        setFile(selectedFile);
        setParsedData(parsed);
        setLastEditedIndex(0);
      }
    } catch (err: any) {
      setError(err.message || "Failed to parse file.");
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (parsedData && shouldScroll) {
      setTimeout(() => {
        rowVirtualizer.scrollToIndex(lastEditedIndex, { align: 'center' });
        setShouldScroll(false);
      }, 100);
    }
  }, [parsedData, shouldScroll, lastEditedIndex, rowVirtualizer]);

  // Sync text to global state without heavy pointer math
  const handleRowChangeUpdate = useCallback((index: number, newText: string) => {
    setLastEditedIndex(index);
    setParsedData(prev => {
      if (!prev) return prev;
      const newRows = [...prev.rows];
      newRows[index] = { ...newRows[index], text: newText };
      return { ...prev, rows: newRows };
    });
  }, []);

  const handleTranslationUpdate = useCallback((index: number, newTranslation: string) => {
    setParsedData(prev => {
      if (!prev) return prev;
      const newRows = [...prev.rows];
      newRows[index] = { ...newRows[index], translationAid: newTranslation };
      return { ...prev, rows: newRows };
    });
  }, []);

  // Highly optimized global update function
  const handleRowBlurUpdate = useCallback((index: number, newText: string) => {
    if (!parsedData) return;
    
    setLastEditedIndex(index);
    startTransition(() => {
      setParsedData(prev => {
        if (!prev) return prev;
        const newRows = [...prev.rows];
        const row = newRows[index];
        
        const oldLen = getSjisByteCount(row.originalText || '');
        const newLen = getSjisByteCount(newText || '');
        const diff = newLen - oldLen;
        
        if (diff !== 0) {
          // Update subsequent pointers
          for (let i = index + 1; i < newRows.length; i++) {
            if (newRows[i].pointerHex !== "00000000") {
              newRows[i] = { 
                ...newRows[i], 
                pointerHex: AddToLittleEndian(newRows[i].pointerHex, diff) 
              };
            }
          }
        }
        
        // Update text and sync originalText to prevent double-counting
        newRows[index] = { ...row, text: newText, originalText: newText };
        
        return { ...prev, rows: newRows };
      });
    });
  }, [parsedData]);

  const handleExport = async () => {
    if (!parsedData || !file) return;
    
    try {
      setLoading(true);
      const binaryData = rebuildFile(parsedData);
      const defaultName = `patched_${parsedData.originalFileName}`;
      
      if ('showSaveFilePicker' in window) {
        // @ts-expect-error File System Access API types might be missing
        const handle = await window.showSaveFilePicker({
          suggestedName: defaultName,
          types: [{
            description: 'Game Binary File',
            accept: { 'application/octet-stream': ['.msg', '.sbt'] },
          }],
        });
        const writable = await handle.createWritable();
        await writable.write(binaryData);
        await writable.close();
      } else {
        const blob = new Blob([binaryData.buffer as ArrayBuffer], { type: 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = defaultName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        setError("Failed to export file: " + err.message);
        console.error(err);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSaveProject = async () => {
    if (!parsedData || !file) return;
    try {
      const projectData = {
        ...parsedData,
        headerBytes: Array.from(parsedData.headerBytes),
        paddingBytes: parsedData.paddingBytes ? Array.from(parsedData.paddingBytes) : undefined,
        lastEditedIndex
      };
      const json = JSON.stringify(projectData);
      const baseName = file.name.endsWith('.nteproj') ? file.name.replace('.nteproj', '') : file.name;
      const defaultName = `${baseName}.nteproj`;
      
      if ('showSaveFilePicker' in window) {
        // @ts-expect-error File System Access API
        const handle = await window.showSaveFilePicker({
          suggestedName: defaultName,
          types: [{
            description: 'NTE Project File',
            accept: { 'application/json': ['.nteproj'] },
          }],
        });
        const writable = await handle.createWritable();
        await writable.write(json);
        await writable.close();
      } else {
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = defaultName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        setError("Failed to save project: " + err.message);
        console.error(err);
      }
    }
  };

  return (
    <div className="app-container">
      <header className="header">
        <div className="header-title">
          <FileType size={24} color="var(--accent)" />
          <span>NDS Text Editor</span>
        </div>
        
        {parsedData && (
          <div style={{ display: 'flex', gap: '10px' }}>
            <button className="btn btn-secondary" onClick={() => { setFile(null); setParsedData(null); }}>
              <RefreshCw size={16} /> Close
            </button>
            <button className="btn btn-secondary" onClick={handleSaveProject} disabled={loading} style={{ background: 'var(--bg-secondary)', borderColor: 'var(--accent)', color: 'var(--accent)' }}>
              <Save size={16} /> Save Project
            </button>
            <button className="btn btn-primary" onClick={handleExport} disabled={loading}>
              <Download size={16} /> Export Patched File
            </button>
          </div>
        )}
      </header>

      {error && (
        <div style={{ padding: '10px', background: '#300', color: '#f55', borderBottom: '1px solid #500' }}>
          {error}
        </div>
      )}

      {!parsedData ? (
        <main className="upload-container">
          <div 
            className="dropzone"
            onDragOver={(e) => { e.preventDefault(); e.currentTarget.style.borderColor = 'var(--accent)'; }}
            onDragLeave={(e) => { e.preventDefault(); e.currentTarget.style.borderColor = 'var(--border-color)'; }}
            onDrop={handleFileDrop}
            onClick={() => fileInputRef.current?.click()}
          >
            {loading ? (
              <RefreshCw size={48} color="var(--accent)" style={{ animation: 'spin 1s linear infinite' }} />
            ) : (
              <UploadCloud size={48} color="var(--accent)" />
            )}
            <h2 style={{ margin: '16px 0 8px', textAlign: 'center' }}>{loading ? "Parsing..." : "Drop .msg, .sbt, or .nteproj file here"}</h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>or click to browse</p>
            <input 
              type="file" 
              ref={fileInputRef} 
              style={{ display: 'none' }} 
              accept=".msg,.sbt,.nteproj" 
              onChange={handleFileSelect}
            />
          </div>
        </main>
      ) : (
        <>
          <div className="editor-container" ref={containerRef} style={{ overflowY: 'auto' }}>
            <div style={{ height: `${rowVirtualizer.getTotalSize()}px`, width: '100%', position: 'relative' }}>
              {rowVirtualizer.getVirtualItems().map((virtualRow) => (
                <EditorRow
                  key={virtualRow.index}
                  index={virtualRow.index}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                  data={parsedData.rows}
                  onBlurUpdate={handleRowBlurUpdate}
                  onChangeUpdate={handleRowChangeUpdate}
                  onTranslationUpdate={handleTranslationUpdate}
                  measureRef={rowVirtualizer.measureElement}
                />
              ))}
            </div>
          </div>
          
          <footer className="stats">
            <strong>File:</strong> {file?.name} | <strong>Type:</strong> {parsedData.type.toUpperCase()} | <strong>Rows:</strong> {parsedData.rows.length}
          </footer>
        </>
      )}
      <style>{`
        @keyframes spin { 100% { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}

export default App;
