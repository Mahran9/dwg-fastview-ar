import React, { useState } from "react";
import { X, Plus, Trash2, Edit3, ChevronDown, MessageSquare } from "lucide-react";
import { t as tr, dir } from "../../i18n";

interface NoteItem {
  id: string;
  text: string;
  position: { x: number; y: number };
  sheetId: string;
  createdAt: string;
}

interface NotesPanelProps {
  notes: NoteItem[];
  activeSheetId: string;
  onAddNote: (text: string, position: { x: number; y: number }) => void;
  onEditNote: (id: string, text: string) => void;
  onDeleteNote: (id: string) => void;
  onClose: () => void;
}

export const NotesPanel: React.FC<NotesPanelProps> = ({
  notes,
  activeSheetId,
  onAddNote,
  onEditNote,
  onDeleteNote,
  onClose,
}) => {
  const [newNoteText, setNewNoteText] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");

  const sheetNotes = notes.filter((n) => n.sheetId === activeSheetId);

  const handleAdd = () => {
    if (newNoteText.trim()) {
      onAddNote(newNoteText.trim(), { x: 0.5, y: 0.5 });
      setNewNoteText("");
    }
  };

  const handleEdit = (note: NoteItem) => {
    setEditingId(note.id);
    setEditText(note.text);
  };

  const handleSaveEdit = (id: string) => {
    onEditNote(id, editText);
    setEditingId(null);
    setEditText("");
  };

  return (
    <div className="qto-panel-slide qto-panel-open" style={{ width: "320px", maxWidth: "100%" }} dir={dir()} role="dialog" aria-label={tr("ملاحظات")}>
      <div className="flex items-center justify-between p-3 border-b border-border-subtle">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-5 h-5 text-accent-primary" />
          <h3 className="text-sm font-bold text-text">{tr("ملاحظات ({0})", [sheetNotes.length])}</h3>
        </div>
        <button onClick={onClose} className="btn btn-icon btn-ghost p-1" aria-label={tr("إغلاق")}><X className="w-4 h-4" /></button>
      </div>

      <div className="p-3 space-y-3">
        <div className="flex gap-2">
          <input
            value={newNoteText}
            onChange={(e) => setNewNoteText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAdd()}
            placeholder={tr("إضافة ملاحظة جديدة...")}
            className="flex-1 h-8 rounded-lg border border-border-subtle px-2 text-sm text-text qto-input-surface"
          />
          <button onClick={handleAdd} className="h-8 w-8 rounded-lg bg-accent-primary text-white"><Plus className="w-4 h-4" /></button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto space-y-2 max-h-[60vh]">
          {sheetNotes.length === 0 ? (
            <div className="text-center text-text-muted py-8 text-sm">{tr("لا توجد ملاحظات")}</div>
          ) : (
            sheetNotes.map((note) => (
              <div key={note.id} className="rounded-lg border border-border-subtle p-2 bg-surface-elevated">
                {editingId === note.id ? (
                  <div className="flex gap-2">
                    <input
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleSaveEdit(note.id)}
                      className="flex-1 h-8 rounded-lg border border-border-subtle px-2 text-sm text-text qto-input-surface"
                      autoFocus
                    />
                    <button onClick={() => handleSaveEdit(note.id)} className="h-8 w-8 rounded-lg bg-teal-500 text-white"><ChevronDown className="w-4 h-4" /></button>
                    <button onClick={() => setEditingId(null)} className="h-8 w-8 rounded-lg border border-border-subtle text-text-muted"><X className="w-4 h-4" /></button>
                  </div>
                ) : (
                  <div className="flex items-start gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-text whitespace-pre-wrap">{note.text}</p>
                      <p className="text-[10px] text-text-muted mt-1">{new Date(note.createdAt).toLocaleString(dir() === "rtl" ? "ar-SA" : "en-GB")}</p>
                    </div>
                    <div className="flex gap-1">
                      <button onClick={() => handleEdit(note)} className="h-7 w-7 rounded-lg hover:bg-surface-hover text-text-muted"><Edit3 className="w-3.5 h-3.5" /></button>
                      <button onClick={() => onDeleteNote(note.id)} className="h-7 w-7 rounded-lg hover:bg-rose-50 text-rose-600"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};