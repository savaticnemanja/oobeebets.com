"use client";

import * as React from "react";
import { FileUp, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { importSheetsAction } from "@/app/actions/sheets";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/** What a server action accepts in one go is 1 MB; sheets are 1–3 KB, so this is a few hundred. */
const MAX_BYTES = 900_000;

/** "Add sheets": paste text, or drop the .txt files as Kashi posts them. */
export function SheetImport() {
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState("");
  const [files, setFiles] = React.useState<File[]>([]);
  const [over, setOver] = React.useState(false);
  const [warnings, setWarnings] = React.useState<string[]>([]);
  const [pending, start] = React.useTransition();

  function choose(list: FileList | null) {
    if (list) setFiles([...list].filter((f) => /\.(txt|text|csv|tsv|json)$/i.test(f.name) || f.type.startsWith("text/")));
  }

  function submit() {
    if (files.reduce((n, f) => n + f.size, text.length) > MAX_BYTES) {
      toast.error("That's too much at once. Add the files in smaller groups.");
      return;
    }
    start(async () => {
      const items = await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() })));
      if (text.trim()) items.push({ name: "", text });
      const r = await importSheetsAction(items.map((i) => ({ text: i.text, name: i.name || undefined })));
      if (!r.ok) {
        toast.error(r.error);
        setWarnings(r.warnings ?? []);
        return;
      }
      toast.success(r.message);
      setText("");
      setFiles([]);
      setWarnings(r.warnings ?? []);
      if (!r.warnings?.length) setOpen(false);
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setWarnings([]);
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus aria-hidden="true" />
          Add sheets
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add Kashi&rsquo;s sheets</DialogTitle>
          <DialogDescription>A table with one row per bet (CSV, JSON or copied from a spreadsheet), or his text slates. What&rsquo;s already here is skipped.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label htmlFor="sheet-text">Paste</Label>
            <Textarea
              id="sheet-text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={9}
              spellCheck={false}
              className="mt-1.5 font-mono text-xs"
              placeholder={"date,league,away,home,market,player,side,line,odds,projection,probability\n2026-12-23,NBA,NYK,CLE,rebounds,Jarrett Allen,over,7.5,-122,8.6,0.61"}
            />
          </div>
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              choose(e.dataTransfer.files);
            }}
            className={cn(
              "flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-5 text-sm text-fg-muted transition-colors focus-within:border-brand hover:border-brand/50 hover:text-fg",
              over ? "border-brand bg-brand/5" : "border-border-strong",
            )}
          >
            <FileUp className="size-4" aria-hidden="true" />
            {files.length ? `${files.length} file${files.length === 1 ? "" : "s"} ready` : "Drop files here, or choose them"}
            <input type="file" multiple accept=".txt,.csv,.tsv,.json,text/plain" className="sr-only" onChange={(e) => choose(e.target.files)} />
          </label>
          {warnings.length > 0 && (
            <ul className="max-h-32 space-y-1 overflow-y-auto rounded-lg border border-pending/30 bg-pending-dim px-3 py-2 text-xs text-pending">
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
          <Button className="w-full" onClick={submit} disabled={pending || (!text.trim() && files.length === 0)}>
            {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
            Add
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
