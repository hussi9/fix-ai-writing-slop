import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
    Accordion, Alert, Button, Card, Chip, Description, Label, Link, ListBox, Modal,
    Select, Spinner, TextArea, TextField, ToggleButton, ToggleButtonGroup, Tooltip,
} from "@heroui/react";
import {
    ArrowRight, ArrowUpRight, BookOpen, Check, CheckCircle2, ChevronDown,
    CircleAlert, Clipboard, GitCompareArrows, PenLine, Plus, RefreshCw,
    ScanText, ShieldCheck, Sparkles, Trash2, X,
} from "lucide-react";
import { Editor } from "./Editor.jsx";
import { difference, plural, request, summarize, wordCount } from "./editor-utils.js";
import "./styles.css";

const DEFAULT_MODEL = "qwen3:4b-instruct";
const EMPTY = [];
const PROJECT_URL = "https://github.com/hussi9/fix-ai-writing-slop";
const icon = { size: 16, strokeWidth: 1.85, "aria-hidden": true };

function useAudit(text, enabled = true) {
    const [result, setResult] = useState(null);
    const [error, setError] = useState(null);
    useEffect(() => {
        if (!enabled || !text.trim()) {
            setResult(null);
            setError(null);
            return;
        }
        setError(null);
        setResult(null);
        if ([...text].length > 20000) {
            setError({ text, message: "The checker accepts up to 20,000 characters. Split this draft into shorter sections." });
            return;
        }
        const controller = new AbortController();
        let current = true;
        const timer = setTimeout(async () => {
            try {
                const data = await request("/api/analyze", { text }, controller.signal);
                if (current) setResult({ text, data });
            } catch (err) {
                if (current && err.name !== "AbortError") setError({ text, message: err.message });
            }
        }, 260);
        return () => { current = false; clearTimeout(timer); controller.abort(); };
    }, [text, enabled]);
    const audit = result?.text === text ? result.data : null;
    const message = error?.text === text ? error.message : null;
    return { audit, error: message, checking: enabled && !!text.trim() && !audit && !message };
}

function Picker({ label, options, value, onChange, placeholder, disabled, className = "" }) {
    return <Select aria-label={label} className={`picker ${className}`} placeholder={placeholder}
        value={value || null} onChange={onChange} isDisabled={disabled}>
        <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
        </Select.Trigger>
        <Select.Popover>
            <ListBox>
                {options.map(option => <ListBox.Item key={option.id} id={option.id} textValue={option.name}>
                    {option.name}<ListBox.ItemIndicator />
                </ListBox.Item>)}
            </ListBox>
        </Select.Popover>
    </Select>;
}

function IconAction({ label, children, onPress, disabled, id }) {
    return <Tooltip delay={500}>
        <Button id={id} isIconOnly size="sm" variant="tertiary" aria-label={label} isDisabled={disabled} onPress={onPress}>{children}</Button>
        <Tooltip.Content>{label}</Tooltip.Content>
    </Tooltip>;
}

function Status({ status, text }) {
    return <span className={`status ${status}`} role="status">
        {status === "checking" ? <Spinner size="sm" color="current" /> : <span className="status-dot" />}
        {text}
    </span>;
}

function SectionAccordion({ label, children, prefix, id }) {
    return <Accordion className="inline-accordion" id={id}>
        <Accordion.Item id="content">
            <Accordion.Heading><Accordion.Trigger>
                {prefix}<span>{label}</span><Accordion.Indicator><ChevronDown {...icon}/></Accordion.Indicator>
            </Accordion.Trigger></Accordion.Heading>
            <Accordion.Panel><Accordion.Body>{children}</Accordion.Body></Accordion.Panel>
        </Accordion.Item>
    </Accordion>;
}

function MetricRows({ draft, revision, compare }) {
    return <div className={`metric-rows ${compare ? "compared" : ""}`}>
        {compare && <div className="metric-label-row"><span/><span>Draft</span><span>Revision</span></div>}
        {[
            ["Style findings", "style", "style-count"],
            ["Text artifacts", "artifacts", "artifact-count"],
            ["Study words", "occurrences", "study-count"],
        ].map(([label, key, id]) => <div className="metric-row" key={key}>
            <span>{label}</span>
            <strong id={id} className={draft?.[key] > 0 ? "attention" : ""}>{draft?.[key] ?? "–"}</strong>
            {compare && <strong className={revision?.[key] > 0 ? "attention" : ""}>{revision?.[key] ?? "–"}</strong>}
        </div>)}
    </div>;
}

function Vocabulary({ summary, audit }) {
    return <SectionAccordion label="Research vocabulary" prefix={<BookOpen {...icon}/>} id="study-details">
        <p className="support-copy">Words associated with AI-assisted prose in a published study. Context matters.</p>
        <div id="study-terms" className="study-terms">
            {summary?.terms.length ? summary.terms.slice(0, 10).map(([word, info]) =>
                <Chip color="default" variant="secondary" size="sm" key={word}>{word} ×{info.count}</Chip>)
                : <p className="support-copy">{summary ? "No study words found." : "Add a draft to check its wording."}</p>}
        </div>
        {audit && <div className="vocabulary-groups">
            {Object.entries(audit.profile.groups).map(([group, info]) =>
                <div key={group}><span>{group}</span><strong>{info.count}</strong></div>)}
            {summary?.terms.length > 10 && <div className="study-terms">
                {summary.terms.slice(10).map(([word, info]) => <Chip color="default" variant="secondary" size="sm" key={word}>{word} ×{info.count}</Chip>)}
            </div>}
        </div>}
    </SectionAccordion>;
}

function EmptyState({ title, body, icon: Icon = CheckCircle2, children }) {
    return <div className="empty-state">
        <span className="empty-state-icon"><Icon size={22} strokeWidth={1.6}/></span>
        <h3>{title}</h3><p>{body}</p>{children}
    </div>;
}

function Finding({ finding, model, onFocus, onApply }) {
    const title = finding.kind.replace(/^(style|model):\s*/, "");
    return <article className="finding">
        <Button variant="ghost" className="finding-trigger" onPress={() => onFocus(finding)}>
            <span className="finding-meta">
                <span className={`finding-kind ${finding.severity === "block" ? "danger" : model ? "model" : ""}`}>
                    {title[0].toUpperCase() + title.slice(1)}
                </span><span className="finding-line">Line {finding.line}<ArrowUpRight size={13}/></span>
            </span>
            {finding.excerpt && <span className="finding-quote">{finding.excerpt}</span>}
            {finding.description && <span className="finding-description">{finding.description}</span>}
        </Button>
        {onApply && typeof finding.replacement === "string" &&
            <Button variant="secondary" size="sm" className="apply-finding" onPress={() => onApply(finding)}>Apply in revision <ArrowRight size={14}/></Button>}
    </article>;
}

function NoteList({ title, items, onFocus, model, onApply }) {
    return <section className="notes-list">
        <div className="notes-heading"><h3>{title}</h3><span>{plural(items.length, "finding")}</span></div>
        {items.map(item => <Finding key={item.id} finding={item} model={model} onFocus={onFocus} onApply={onApply}/>)}
    </section>;
}

function ReviewPanel({ draftText, draftAudit, auditState, modelNotes, onFocus, running }) {
    const local = draftAudit?.findings ?? EMPTY;
    const total = local.length + (modelNotes?.length ?? 0);
    const summary = summarize(draftAudit);
    return <Card className="review-panel surface-panel">
        <Card.Header className="panel-heading">
            <div><h2 id="review-title">Review notes</h2><p>Advisory findings on your draft</p></div>
            <Chip variant="soft" color={total ? "warning" : "default"} size="sm" id="review-count">{plural(total, "note")}</Chip>
        </Card.Header>
        <div className="review-metrics"><MetricRows draft={summary}/></div>
        <Card.Content id="review-content" className="review-content">
            {!draftText.trim() ? <EmptyState title="Ready for a draft" body="Paste text or try an example to see the live wording checks." icon={ScanText}/>
                : auditState.error ? <EmptyState title="Review unavailable" body={auditState.error} icon={CircleAlert}/>
                : auditState.checking ? <div className="checking-content"><Spinner size="sm"/>Checking wording…</div>
                : local.length ? <NoteList title="Wording & artifacts" items={local} onFocus={onFocus}/>
                : <EmptyState title="No local findings" body="A manual read or model review can still help."/>}
            {running && <div className="checking-content"><Spinner size="sm"/>Reviewing with the local model…</div>}
            {modelNotes !== null && (modelNotes.length ? <NoteList title="Model review" items={modelNotes} model onFocus={onFocus}/>
                : <p className="muted-status">The model identified no additional passages to review.</p>)}
        </Card.Content>
        <Card.Footer className="review-foot">
            <Vocabulary summary={summary} audit={draftAudit}/>
            <p className="review-disclaimer">Wording patterns cannot establish authorship or writing quality.</p>
        </Card.Footer>
    </Card>;
}

function Diff({ draft, revision, stale }) {
    const segments = useMemo(() => difference(draft, revision), [draft, revision]);
    return <div id="diff" className="diff" aria-label="Revision changes">
        <div className="diff-legend">{stale && <span className="diff-base-label">Changes from the original draft</span>}<Chip size="sm" color="danger" variant="soft">Removed</Chip>
            <Chip size="sm" color="success" variant="soft">Added</Chip></div>
        <div className="diff-text">{segments.map((segment, index) => {
            if (segment.kind === "delete") return <del key={index}>{segment.text}</del>;
            if (segment.kind === "insert") return <ins key={index}>{segment.text}</ins>;
            return <React.Fragment key={index}>{segment.text}</React.Fragment>;
        })}</div>
    </div>;
}

function App() {
    const [draftText, setDraft] = useState("");
    const [revisionText, setRevision] = useState("");
    const [reference, setReference] = useState("");
    const [examples, setExamples] = useState(null);
    const [lastExample, setLastExample] = useState(null);
    const [mode, setMode] = useState("review");
    const [models, setModels] = useState([]);
    const [model, setModel] = useState("");
    const [checkingModels, setCheckingModels] = useState(true);
    const [rewriteStyle, setRewriteStyle] = useState("polish");
    const [running, setRunning] = useState(false);
    const [comparing, setComparing] = useState(false);
    const [revisionBase, setRevisionBase] = useState(null);
    const [modelNotes, setModelNotes] = useState(null);
    const [message, setMessage] = useState(null);
    const [confirmation, setConfirmation] = useState(null);
    const draftRef = useRef(null);
    const revisionRef = useRef(null);
    const latest = useRef({ draftText, revisionText, reference, running });
    latest.current = { draftText, revisionText, reference, running };
    const auditState = useAudit(draftText);
    const revisionState = useAudit(revisionText, mode === "fix");
    const audit = auditState.audit;
    const revisionAudit = revisionState.audit;
    const draftSummary = summarize(audit);
    const revisionSummary = summarize(revisionAudit);
    const modelReady = !checkingModels && models.length > 0;
    const charCount = [...draftText].length;
    const draftWords = audit?.words ?? wordCount(draftText);
    const revisionWords = revisionAudit?.words ?? wordCount(revisionText);
    const isExample = lastExample !== null && draftText === lastExample;
    const staleRevision = revisionBase !== null && revisionBase !== draftText && !!revisionText;
    const candidates = audit?.findings.filter(f => typeof f.replacement === "string") ?? EMPTY;
    const [voiceExpanded, setVoiceExpanded] = useState(false);

    function notice(text, error = false) { setMessage({ text, error }); }
    function updateDraft(text) {
        latest.current.draftText = text;
        setDraft(text);
        setModelNotes(null);
    }
    function updateRevision(text) {
        latest.current.revisionText = text;
        setRevision(text);
        setRevisionBase(prev => prev ?? latest.current.draftText);
    }
    function resetRevision() {
        latest.current.revisionText = "";
        setRevision("");
        setRevisionBase(null);
        setComparing(false);
    }
    function updateReference(text) {
        latest.current.reference = text;
        setReference(text);
        setModelNotes(null);
    }
    async function refreshModels() {
        setCheckingModels(true);
        try {
            const status = await request("/api/status");
            const available = status.available ? status.models : [];
            setModels(available);
            setModel(previous => available.includes(previous) ? previous : available.includes(DEFAULT_MODEL) ? DEFAULT_MODEL : available[0] ?? "");
        } catch {
            setModels([]);
            setModel("");
        } finally {
            setCheckingModels(false);
        }
    }
    useEffect(() => {
        let mounted = true;
        request("/api/examples").then(data => {
            if (!mounted) return;
            setExamples(data);
            if (!latest.current.draftText) {
                updateDraft(data.technical);
                setLastExample(data.technical);
            }
        }).catch(() => mounted && notice("Examples could not be loaded. You can still paste a draft.", true));
        refreshModels();
        return () => { mounted = false; };
    }, []);

    function confirm(title, body, action, label) {
        setConfirmation({ title, body, action, label });
    }
    function replaceDraft(text, example = null) {
        updateDraft(text);
        setLastExample(example);
        resetRevision();
        setMessage(null);
    }
    function newDraft() {
        const action = () => { replaceDraft(""); requestAnimationFrame(() => draftRef.current?.focus()); };
        if (draftText && !isExample || revisionText) confirm("Start a new draft?", "Your current draft and revision will be cleared.", action, "Start new draft");
        else action();
    }
    function chooseExample(key) {
        if (!examples?.[key]) return;
        const action = () => replaceDraft(examples[key], examples[key]);
        if (draftText && !isExample || revisionText) confirm("Replace current draft?", "The selected example will replace your draft and revision.", action, "Load example");
        else action();
    }
    function focusFinding(finding) {
        if (latest.current.draftText.slice(finding.start, finding.end) !== finding.excerpt) {
            notice("That passage has changed. Wait for the updated review.", true);
            return;
        }
        draftRef.current?.select(finding.start, finding.end);
    }
    function startRevision() {
        setRevisionBase(draftText);
        setComparing(false);
        updateRevision(draftText);
        requestAnimationFrame(() => revisionRef.current?.focus());
    }
    function applyFinding(finding) {
        if (draftText.slice(finding.start, finding.end) !== finding.excerpt) {
            notice("That passage has changed. Wait for the updated review.", true);
            return;
        }
        if (revisionText && (revisionBase !== draftText || revisionText.slice(0, finding.end) !== draftText.slice(0, finding.end))) {
            notice("The revision has other edits in this passage. Apply the suggestion manually or use your revision as the draft first.", true);
            return;
        }
        const base = revisionText || draftText;
        setRevisionBase(draftText);
        updateRevision(base.slice(0, finding.start) + finding.replacement + base.slice(finding.end));
        setComparing(true);
        notice("Suggestion applied to the revision.");
    }
    function adoptRevision() {
        if (!revisionText) return;
        const action = () => {
            updateDraft(revisionText);
            resetRevision();
            setLastExample(null);
            notice("Revision accepted as your draft.");
        };
        if (staleRevision) confirm("Replace revised draft?", "The original draft changed after this revision was created. Confirm that you want to replace it.", action, "Use revision");
        else action();
    }
    async function copy(text) {
        if (!text) return;
        try { await navigator.clipboard.writeText(text); notice("Copied to clipboard."); }
        catch { notice("Clipboard unavailable. Select the text and copy it from the editor.", true); }
    }
    async function runModel() {
        if (latest.current.running || !draftText.trim() || !model || charCount > 10000) return;
        latest.current.running = true;
        setRunning(true);
        setMessage(null);
        const snapshot = { draftText, revisionText, reference };
        try {
            const body = { text: snapshot.draftText, model, reference };
            if (mode === "review") {
                const response = await request("/api/review", body);
                if (latest.current.draftText !== snapshot.draftText || latest.current.reference !== snapshot.reference) {
                    notice("The draft or voice reference changed during review. Run Review again for the current text.", true);
                    return;
                }
                setModelNotes(response.findings);
                notice(`Model review complete. ${plural(response.findings.length, "additional note")} returned.`);
            } else {
                const response = await request("/api/rewrite", { ...body, mode: rewriteStyle });
                if (latest.current.revisionText !== snapshot.revisionText) {
                    notice("The revision changed while the model was working. Your edits have been kept. Run Improve again when ready.", true);
                    return;
                }
                setRevisionBase(snapshot.draftText);
                updateRevision(response.text);
                setComparing(true);
                if (latest.current.draftText !== snapshot.draftText || latest.current.reference !== snapshot.reference) {
                    notice("The draft or voice reference changed during generation. Review the changes before using this revision.", true);
                } else notice("Revision ready. Review the changes or use it as your draft.");
            }
        } catch (error) {
            notice(error.message || "The local model request failed. Your draft is unchanged.", true);
        } finally {
            latest.current.running = false;
            setRunning(false);
        }
    }

    return <>
        <a className="skip-link" href="#draft" onClick={e => {e.preventDefault(); draftRef.current?.focus();}}>Skip to editor</a>
        <header className="app-header">
            <Link className="brand" href={PROJECT_URL} target="_blank" rel="noreferrer">
                <span className="brand-mark">f<span>.</span></span><span>Fix AI Writing Slop</span>
            </Link>
            <div className="header-actions"><span className="local-label"><ShieldCheck {...icon}/> Local workspace</span>
                <Link className="github-link" aria-label="GitHub repository" href={PROJECT_URL} target="_blank" rel="noreferrer"><span>GitHub</span><ArrowUpRight size={13}/></Link>
            </div>
        </header>
        <main className="page">
            <div className="workspace-heading">
                <div><h1>Writing desk</h1><p>Review the wording. Keep your voice and meaning.</p></div>
                <div className="document-actions">
                    <Picker className="example-picker" label="Load an example" options={[{id:"technical",name:"Technical update"},{id:"social",name:"LinkedIn post"}]} placeholder="Try an example" disabled={!examples || running} onChange={chooseExample}/>
                    <Button variant="outline" id="new-draft" onPress={newDraft} isDisabled={running}><Plus {...icon}/>New draft</Button>
                </div>
            </div>
            <Card className="command-bar surface-panel">
                <div className="toolbar">
                    <ToggleButtonGroup aria-label="Editing mode" className="mode-group" selectionMode="single" disallowEmptySelection
                        selectedKeys={new Set([mode])} isDisabled={running} onSelectionChange={keys => setMode([...keys][0] ?? mode)}>
                        <ToggleButton id="review"><ScanText {...icon}/>Review</ToggleButton>
                        <ToggleButton id="fix"><PenLine {...icon}/>Fix</ToggleButton>
                    </ToggleButtonGroup>
                    <div className="toolbar-actions">
                        <Button className="voice-button" variant={voiceExpanded ? "secondary" : "tertiary"} onPress={() => setVoiceExpanded(!voiceExpanded)} aria-expanded={voiceExpanded} aria-controls="voice-panel">
                            <BookOpen {...icon}/>Voice reference{reference && <span className="reference-indicator" aria-label="Provided"/>}
                        </Button>
                        <div className="model-controls">
                            <Picker label="Local model" className="model-picker" options={models.map(name => ({id:name,name}))}
                                value={model} onChange={setModel} placeholder={checkingModels ? "Checking models…" : "No local model"} disabled={!modelReady || running}/>
                            {mode === "fix" && <Picker label="Editing style" className="style-picker" options={[{id:"polish",name:"Polish"},{id:"concise",name:"Concise"}]}
                                value={rewriteStyle} onChange={setRewriteStyle} disabled={running}/>}
                            <Button id="run-model" className="run-button" isPending={running} isDisabled={!modelReady || !draftText.trim() || charCount > 10000} onPress={runModel}>
                                {running ? <Spinner size="sm" color="current"/> : <Sparkles {...icon}/>}
                                {running ? mode === "review" ? "Reviewing…" : "Improving…" : mode === "review" ? "Review draft" : "Improve draft"}
                            </Button>
                        </div>
                    </div>
                </div>
                {voiceExpanded && <div className="voice-panel" id="voice-panel">
                    <TextField value={reference} onChange={updateReference} name="voice-reference">
                        <Label>Author's writing sample <span className="optional">Optional</span></Label>
                        <TextArea id="reference-text" rows={3} maxLength={4000} placeholder="Paste a sample to help the model match your voice and wording."/>
                        <Description className="voice-description"><span>Used for tone and phrasing.</span><span>{reference.length.toLocaleString()} / 4,000</span></Description>
                    </TextField>
                </div>}
                {!checkingModels && !modelReady && <Alert status="warning" className="inline-alert">
                    <Alert.Indicator/><Alert.Content><Alert.Title>Local model is offline</Alert.Title>
                        <Alert.Description>Live wording checks and manual editing are available. Connect Ollama for AI review and fixes.</Alert.Description></Alert.Content>
                    <Button size="sm" variant="secondary" onPress={refreshModels}><RefreshCw size={14}/>Refresh</Button>
                </Alert>}
                {charCount > 10000 && <Alert status="warning" className="inline-alert"><Alert.Indicator/><Alert.Content><Alert.Description>Model requests accept up to 10,000 characters. Split your draft to run an AI review or fix.</Alert.Description></Alert.Content></Alert>}
                {message && <Alert status={message.error ? "danger" : "success"} className="inline-alert" id="operation-message">
                    <Alert.Indicator/><Alert.Content><Alert.Description>{message.text}</Alert.Description></Alert.Content>
                    <Button variant="ghost" size="sm" isIconOnly aria-label="Dismiss message" onPress={() => setMessage(null)}><X size={15}/></Button>
                </Alert>}
            </Card>

            <div className={`workspace ${mode === "fix" ? "fix-workspace" : ""}`}>
                <Card className="surface-panel editor-panel">
                    <Card.Header className="panel-heading">
                        <div><h2 id="draft-title">Your draft</h2><div className="pane-meta"><span id="draft-words">{plural(draftWords,"word")}</span>{isExample && <Chip size="sm" color="default" variant="soft">Example</Chip>}</div></div>
                        <div className="pane-actions">
                            <IconAction id="copy-draft" label="Copy draft" disabled={!draftText} onPress={() => copy(draftText)}><Clipboard {...icon}/></IconAction>
                            <IconAction id="clear-draft" label="Clear draft" disabled={!draftText || running} onPress={() => {updateDraft(""); setLastExample(null); draftRef.current?.focus();}}><Trash2 {...icon}/></IconAction>
                        </div>
                    </Card.Header>
                    <Card.Content className="editor-area">
                        <Editor id="draft" label="draft-title" ref={draftRef} value={draftText} onChange={updateDraft} placeholder="Paste or type your draft here…"/>
                    </Card.Content>
                    <Card.Footer className="panel-footer">
                        <Status status={auditState.checking ? "checking" : auditState.error ? "error" : "ready"} text={auditState.checking ? "Checking wording" : auditState.error ? "Check unavailable" : draftText.trim() ? "Live checks up to date" : "Ready"}/>
                        <span id="draft-chars">{plural(charCount,"character")}</span>
                    </Card.Footer>
                </Card>

                {mode === "review" ? <ReviewPanel draftText={draftText} draftAudit={audit} auditState={auditState} modelNotes={modelNotes} onFocus={focusFinding} running={running}/>
                    : <Card className="surface-panel editor-panel revision-panel">
                    <Card.Header className="panel-heading">
                        <div><h2 id="revision-title">Revision</h2><div className="pane-meta"><span id="revision-words">{plural(revisionWords,"word")}</span>
                            {revisionText && <span className="word-change">{revisionWords < draftWords ? `−${draftWords - revisionWords} words` : revisionWords > draftWords ? `+${revisionWords - draftWords} words` : "Same word count"}</span>}</div></div>
                        <div className="pane-actions revision-actions">
                            <IconAction id="copy-revision" label="Copy revision" disabled={!revisionText} onPress={() => copy(revisionText)}><Clipboard {...icon}/></IconAction>
                            <Button id="compare-revision" size="sm" variant={comparing ? "secondary" : "tertiary"} isDisabled={!revisionText} onPress={() => setComparing(!comparing)} aria-pressed={comparing}>
                                {comparing ? <PenLine size={15}/> : <GitCompareArrows size={15}/>} {comparing ? "Edit" : "Changes"}
                            </Button>
                            <Button id="accept-revision" size="sm" variant="primary" isDisabled={!revisionText || running} onPress={adoptRevision}><Check size={15}/>Use revision</Button>
                        </div>
                    </Card.Header>
                    <Card.Content className="editor-area revision-area">
                        <Editor id="revision" label="revision-title" ref={revisionRef} value={revisionText} onChange={updateRevision} hidden={comparing && !!revisionText || revisionBase === null} placeholder="Type or paste your revision…"/>
                        {comparing && revisionText ? <Diff draft={revisionBase ?? draftText} revision={revisionText} stale={staleRevision}/>
                            : revisionBase === null && <EmptyState title={running ? "Preparing revision" : "Make a revision"} body={running ? "Your local model is working on the draft." : "Improve with a local model or start with a copy and edit manually."} icon={PenLine}>
                                {running ? <Spinner size="md"/> : <Button id="start-revision" variant="outline" onPress={startRevision} isDisabled={!draftText.trim()}>Start from draft <ArrowRight size={15}/></Button>}
                            </EmptyState>}
                    </Card.Content>
                    <Card.Footer className="panel-footer"><span>{staleRevision ? "Draft changed · compare before accepting" : "Original draft preserved"}</span><span id="revision-chars">{plural([...revisionText].length, "character")}</span></Card.Footer>
                </Card>}
            </div>
            {mode === "fix" && <Card className="surface-panel fix-insights">
                <Card.Header className="panel-heading"><div><h2>Writing checks</h2><p>Compare the draft and your revision.</p></div>
                    {revisionState.checking && <Status status="checking" text="Checking revision"/>}
                </Card.Header>
                <Card.Content className="fix-insights-grid">
                    <div><MetricRows draft={draftSummary} revision={revisionSummary} compare/>
                        {revisionState.error && <p className="support-copy">{revisionState.error}</p>}
                        <p className="review-disclaimer">Wording patterns cannot establish authorship or writing quality.</p>
                    </div>
                    <div><h3 className="insight-title">Safe local corrections</h3>
                        {candidates.length ? <NoteList title="Suggested fixes" items={candidates} onFocus={focusFinding} onApply={applyFinding}/>
                            : <p className="support-copy">No direct local replacements. You can use your model or edit the revision manually.</p>}
                        <Vocabulary summary={draftSummary} audit={audit}/>
                    </div>
                </Card.Content>
            </Card>}
            <footer className="app-footer">
                <div><ShieldCheck size={14}/><span>Drafts stay on this machine.</span></div>
                <div className="footer-actions">
                    <Status status={checkingModels ? "checking" : modelReady ? "ready" : "error"} text={checkingModels ? "Checking Ollama" : modelReady ? plural(models.length,"local model") + " available" : "Ollama offline"}/>
                    <Button size="sm" variant="ghost" onPress={refreshModels} isDisabled={checkingModels || running} aria-label="Refresh local models"><RefreshCw size={14}/></Button>
                    <Link href="https://ollama.com" target="_blank" rel="noreferrer">Ollama setup <ArrowUpRight size={13}/></Link>
                </div>
            </footer>
            {!checkingModels && !modelReady && <div className="setup-panel"><SectionAccordion label="Connect Ollama" prefix={<CircleAlert {...icon}/>}>
                <ol><li>Install Ollama from <Link href="https://ollama.com" target="_blank" rel="noreferrer">ollama.com</Link>.</li><li>Run <code>ollama serve</code> if the service is stopped.</li><li>Download a model with <code>ollama pull qwen3:4b-instruct</code>.</li></ol>
                <Button variant="secondary" size="sm" onPress={refreshModels}>Refresh models</Button>
            </SectionAccordion></div>}
        </main>
        <Modal.Backdrop isOpen={!!confirmation} onOpenChange={open => !open && setConfirmation(null)}>
            <Modal.Container><Modal.Dialog>
                <Modal.CloseTrigger/>
                <Modal.Header><Modal.Heading>{confirmation?.title}</Modal.Heading></Modal.Header>
                <Modal.Body><p>{confirmation?.body}</p></Modal.Body>
                <Modal.Footer><Button variant="secondary" slot="close">Cancel</Button><Button variant="danger" onPress={() => { const action = confirmation?.action; setConfirmation(null); action?.(); }}>{confirmation?.label}</Button></Modal.Footer>
            </Modal.Dialog></Modal.Container>
        </Modal.Backdrop>
    </>;
}

createRoot(document.getElementById("root")).render(<App/>);
