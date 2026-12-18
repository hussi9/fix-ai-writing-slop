"use strict";

const byId = (id) => document.getElementById(id);
const Delta = Quill.import("delta");
const state = {
    mode: "review",
    examples: null,
    audit: null,
    auditText: null,
    auditError: null,
    modelNotes: null,
    models: [],
    checkingModels: true,
    running: false,
    comparing: false,
    revisionBase: null,
    lastExample: null,
};
let auditTimer;
let auditController;
let auditSequence = 0;

function makeEditor(id, label, placeholder) {
    const editor = new Quill(`#${id}`, {
        theme: "snow",
        formats: [],
        placeholder,
        modules: {toolbar: false},
    });
    editor.root.setAttribute("role", "textbox");
    editor.root.setAttribute("aria-multiline", "true");
    editor.root.setAttribute("aria-labelledby", label);
    editor.root.setAttribute("spellcheck", "true");
    editor.root.addEventListener("paste", (event) => {
        if (!event.clipboardData) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        const text = event.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
        const range = editor.getSelection(true) || {index: editor.getLength() - 1, length: 0};
        editor.updateContents(new Delta().retain(range.index).delete(range.length).insert(text), "user");
        editor.setSelection(range.index + text.length, 0, "silent");
    }, true);
    return editor;
}

const draft = makeEditor("draft", "draft-title", "Paste or type your draft here…");
const revision = makeEditor("revision", "revision-title", "Type or paste your revision…");

// Quill stores one mandatory final newline that is separate from the document text.
function getText(editor) {
    return editor.getText().slice(0, -1);
}

function setText(editor, text) {
    editor.setContents(new Delta().insert(text + "\n"), "api");
}

function wordCount(text) {
    return (text.match(/[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu) || []).length;
}

function plural(count, label) {
    return `${count.toLocaleString()} ${label}${count === 1 ? "" : "s"}`;
}

function node(tag, className, content) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (content !== undefined) element.textContent = content;
    return element;
}

async function request(path, body, signal) {
    const options = {signal};
    if (body !== undefined) {
        options.method = "POST";
        options.headers = {"Content-Type": "application/json"};
        options.body = JSON.stringify(body);
    }
    const response = await fetch(path, options);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "The local request failed.");
    return result;
}

function message(text, error = false) {
    const element = byId("operation-message");
    element.hidden = !text;
    element.textContent = text || "";
    element.classList.toggle("error", error);
}

function setAuditStatus(text, style = "") {
    const element = byId("audit-status");
    element.classList.toggle("working", style === "working");
    element.classList.toggle("error", style === "error");
    element.lastElementChild.textContent = text;
}

function renderCounts() {
    const original = getText(draft);
    const revised = getText(revision);
    const actualWords = state.audit && original === state.auditText ? state.audit.words : wordCount(original);
    byId("draft-words").textContent = plural(actualWords, "word");
    byId("sample-tag").hidden = !state.lastExample || original !== state.lastExample;
    byId("draft-chars").textContent = plural([...original].length, "character");
    byId("revision-words").textContent = plural(wordCount(revised), "word");
    byId("revision-chars").textContent = plural([...revised].length, "character");
    byId("copy-draft").disabled = original.length === 0;
    byId("clear-draft").disabled = original.length === 0;
    byId("revision-empty").hidden = Boolean(revised.length) || state.comparing || state.running;
    byId("copy-revision").disabled = revised.length === 0;
    byId("accept-revision").disabled = revised.length === 0 || state.running;
    byId("compare-revision").disabled = revised.length === 0;
    byId("start-revision").disabled = original.length === 0 || state.running;
    if (state.revisionBase !== null && original !== state.revisionBase && revised.length) {
        byId("revision-footer").textContent = "Draft changed · compare before accepting";
    } else {
        byId("revision-footer").textContent = "Your original draft stays intact";
    }
}

function currentFindings() {
    return state.audit && state.auditText === getText(draft) ? state.audit.findings : [];
}

function renderInsights() {
    const valid = state.audit && state.auditText === getText(draft);
    const findings = currentFindings();
    const style = findings.filter((item) => item.kind.startsWith("style:")).length;
    const artifacts = findings.length - style;
    const terms = valid ? Object.entries(state.audit.profile.terms).sort((a,b) => b[1].count - a[1].count || a[0].localeCompare(b[0])) : [];
    const occurrences = terms.reduce((total, [,value]) => total + value.count, 0);
    for (const [id, count] of [["style-count", style], ["artifact-count", artifacts], ["study-count", occurrences]]) {
        byId(id).textContent = valid ? count.toLocaleString() : "—";
        byId(id).classList.toggle("attention", valid && count > 0);
    }
    const termContainer = byId("study-terms");
    termContainer.replaceChildren();
    for (const [word, info] of terms.slice(0, 10)) {
        const chip = node("span", "term", word);
        chip.append(node("b", null, `×${info.count}`));
        termContainer.append(chip);
    }
    if (terms.length > 10) termContainer.append(node("span", "muted", `+ ${terms.length - 10} more listed below`));
    if (!terms.length) termContainer.append(node("span", "muted", valid ? "No study words found" : "Waiting for a draft"));
    const details = byId("study-details");
    const groups = byId("study-groups");
    details.hidden = !valid || !terms.length;
    groups.replaceChildren();
    if (valid) {
        for (const [group, info] of Object.entries(state.audit.profile.groups)) {
            const row = node("div", "study-group");
            row.append(node("span", null, group[0].toUpperCase() + group.slice(1)), node("strong", null, String(info.count)));
            groups.append(row);
        }
        if (terms.length > 10) {
            const all = node("div", "study-terms");
            for (const [word, info] of terms.slice(10)) all.append(node("span", "term", `${word} ×${info.count}`));
            groups.append(all);
        }
    }
    renderFixActions();
}

function titleFor(kind) {
    const name = kind.replace(/^(style|model):\s*/, "");
    return name[0].toUpperCase() + name.slice(1);
}

function focusFinding(finding) {
    const current = getText(draft);
    if (current.slice(finding.start, finding.end) !== finding.excerpt) {
        message("That passage has changed. Wait for the updated review.", true);
        return;
    }
    draft.root.scrollIntoView({block: "nearest"});
    draft.setSelection(finding.start, Math.max(0, finding.end - finding.start), "user");
}

function findingCard(finding, model = false, compact = false) {
    const card = node("article", `finding-card${finding.severity === "block" ? " blocking" : ""}${model ? " model-finding" : ""}`);
    const link = node("button", "finding-link");
    link.type = "button";
    const meta = node("div", "finding-meta");
    meta.append(node("span", "finding-kind", titleFor(finding.kind)), node("span", "finding-location", `Line ${finding.line}`));
    link.append(meta);
    if (finding.excerpt) link.append(node("p", "finding-quote", finding.excerpt));
    if (finding.description) link.append(node("p", "finding-description", finding.description));
    link.addEventListener("click", () => focusFinding(finding));
    card.append(link);
    if (compact && typeof finding.replacement === "string") {
        const apply = node("button", "button secondary small apply-finding", "Apply in revision");
        apply.type = "button";
        apply.addEventListener("click", () => applyFinding(finding));
        card.append(apply);
    }
    return card;
}

function notesHeading(label, count, model = false) {
    const heading = node("div", model ? "notes-heading model-note-heading" : "notes-heading");
    heading.append(node("span", null, label), node("span", null, plural(count, "finding")));
    return heading;
}

function emptyState(heading, description, icon = "✓") {
    const empty = node("div", "empty-state");
    const decoration = node("div", "empty-icon", icon);
    decoration.setAttribute("aria-hidden", "true");
    empty.append(decoration, node("h3", null, heading), node("p", null, description));
    return empty;
}

function renderReview() {
    const container = byId("review-content");
    const local = currentFindings();
    const model = state.modelNotes || [];
    const total = local.length + model.length;
    byId("review-count").textContent = plural(total, "note");
    byId("review-meta").textContent = state.modelNotes === null ? "Live wording checks" : "Local checks and model review";
    container.replaceChildren();
    if (!getText(draft).trim()) {
        container.append(emptyState("Ready for a draft", "Wording checks and text artifacts will appear here as you type."));
        return;
    }
    if (state.auditError) {
        container.append(emptyState("Review unavailable", state.auditError, "!"));
    } else if (state.auditText !== getText(draft) || !state.audit) {
        container.append(emptyState("Checking your draft", "The live review will update in a moment.", "…"));
    } else if (!local.length) {
        container.append(emptyState("No local findings", "The wording checks found no advisory items. A manual read and model review can still help."));
    } else {
        const list = node("div", "findings-list");
        local.forEach((finding) => list.append(findingCard(finding)));
        container.append(notesHeading("Wording and artifacts", local.length), list);
    }
    if (state.modelNotes !== null) {
        container.append(notesHeading("Model review", model.length, true));
        const list = node("div", "findings-list");
        model.forEach((finding) => list.append(findingCard(finding, true)));
        if (!model.length) list.append(node("p", "muted", "The model identified no additional passages to review."));
        container.append(list);
    }
}

function renderFixActions() {
    const section = byId("fix-findings");
    const list = byId("fix-actions-list");
    section.hidden = state.mode !== "fix";
    list.replaceChildren();
    if (state.mode !== "fix") return;
    const candidates = currentFindings().filter((item) => typeof item.replacement === "string");
    if (!candidates.length) {
        list.append(node("p", null, "No direct local replacements. Use the model or edit your revision manually."));
        return;
    }
    candidates.forEach((finding) => list.append(findingCard(finding, false, true)));
}

function renderModelControls() {
    const modelSelect = byId("model");
    const enabled = state.models.length > 0 && !state.checkingModels;
    modelSelect.disabled = !enabled || state.running;
    const text = getText(draft);
    const hasDraft = text.trim().length > 0;
    const fitsModel = [...text].length <= 10000;
    const action = byId("run-model");
    action.disabled = !enabled || !hasDraft || !fitsModel || state.running;
    action.textContent = state.running ? (state.mode === "review" ? "Reviewing…" : "Improving…") : (state.mode === "review" ? "Review draft ↗" : "Improve draft ↗");
    action.title = !fitsModel ? "Model requests require a draft of 10,000 characters or fewer." : "";
    action.setAttribute("aria-busy", String(state.running));
    byId("mode-review").disabled = state.running;
    byId("mode-fix").disabled = state.running;
    byId("rewrite-style").disabled = state.running;
    byId("rewrite-style").hidden = state.mode !== "fix";
    byId("model-banner").hidden = enabled || state.checkingModels;
    byId("setup-steps").hidden = enabled || state.checkingModels;
    byId("refresh-models").disabled = state.checkingModels;
    byId("setup-refresh").disabled = state.checkingModels;
    byId("setup-description").textContent = state.checkingModels ? "Checking Ollama for available models." : enabled ? `${plural(state.models.length, "model")} available through Ollama. Drafts stay on this machine.` : "Connect Ollama for local AI review and rewriting. The live checker works without a model.";
}

async function refreshModels() {
    if (state.checkingModels && state.models.length) return;
    const select = byId("model");
    const previous = select.value;
    state.checkingModels = true;
    renderModelControls();
    try {
        const status = await request("/api/status");
        state.models = status.available ? status.models : [];
    } catch {
        state.models = [];
    } finally {
        state.checkingModels = false;
    }
    select.replaceChildren();
    if (!state.models.length) select.append(new Option("No local model", ""));
    for (const model of state.models) select.append(new Option(model, model));
    if (state.models.includes(previous)) select.value = previous;
    else if (state.models.includes("qwen3:4b-instruct")) select.value = "qwen3:4b-instruct";
    renderModelControls();
}

function scheduleAudit() {
    clearTimeout(auditTimer);
    if (auditController) auditController.abort();
    auditSequence += 1;
    state.audit = null;
    state.auditText = null;
    state.auditError = null;
    state.modelNotes = null;
    renderCounts();
    renderInsights();
    renderReview();
    renderModelControls();
    if (state.comparing) renderDiff();
    setAuditStatus("Checking", "working");
    auditTimer = setTimeout(analyzeDraft, 260);
}

async function analyzeDraft() {
    const text = getText(draft);
    const sequence = ++auditSequence;
    if ([...text].length > 20000) {
        state.auditError = "The live checker accepts up to 20,000 characters. Split this draft into shorter sections.";
        setAuditStatus("Too long", "error");
        renderReview();
        return;
    }
    auditController = new AbortController();
    try {
        const result = await request("/api/analyze", {text}, auditController.signal);
        if (sequence !== auditSequence || text !== getText(draft)) return;
        state.audit = result;
        state.auditText = text;
        state.auditError = null;
        setAuditStatus("Up to date");
    } catch (error) {
        if (error.name === "AbortError" || sequence !== auditSequence) return;
        state.auditError = error.message;
        setAuditStatus("Unavailable", "error");
    }
    renderCounts();
    renderInsights();
    renderReview();
}

function setMode(mode) {
    if (state.running) return;
    state.mode = mode;
    byId("mode-review").classList.toggle("active", mode === "review");
    byId("mode-review").setAttribute("aria-pressed", String(mode === "review"));
    byId("mode-fix").classList.toggle("active", mode === "fix");
    byId("mode-fix").setAttribute("aria-pressed", String(mode === "fix"));
    byId("review-pane").hidden = mode !== "review";
    byId("revision-pane").hidden = mode !== "fix";
    renderModelControls();
    renderFixActions();
    renderCounts();
    if (state.comparing) renderDiff();
}

function setComparing(value) {
    state.comparing = value;
    byId("compare-revision").setAttribute("aria-pressed", String(value));
    byId("compare-revision").textContent = value ? "Edit" : "Changes";
    byId("revision").hidden = value;
    byId("diff").hidden = !value;
    renderCounts();
    if (value) renderDiff();
}

function tokenise(text) {
    return text.match(/\s+|[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*|[^\s]/gu) || [];
}

// Word-level LCS with a bounded table; very long drafts use a common-prefix/suffix comparison.
function difference(original, revised) {
    const a = tokenise(original);
    const b = tokenise(revised);
    let start = 0;
    let endA = a.length;
    let endB = b.length;
    while (start < endA && start < endB && a[start] === b[start]) start++;
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
    const result = [];
    function add(kind, value) {
        if (!value) return;
        const tail = result[result.length - 1];
        if (tail && tail.kind === kind) tail.text += value;
        else result.push({kind, text: value});
    }
    add("same", a.slice(0, start).join(""));
    const left = a.slice(start, endA);
    const right = b.slice(start, endB);
    if (left.length * right.length > 1400000) {
        add("delete", left.join(""));
        add("insert", right.join(""));
    } else {
        const width = right.length + 1;
        const table = new Uint16Array((left.length + 1) * width);
        for (let i = left.length - 1; i >= 0; i--) {
            for (let j = right.length - 1; j >= 0; j--) {
                const position = i * width + j;
                table[position] = left[i] === right[j] ? table[position + width + 1] + 1 : Math.max(table[position + width], table[position + 1]);
            }
        }
        let i = 0;
        let j = 0;
        while (i < left.length || j < right.length) {
            if (i < left.length && j < right.length && left[i] === right[j]) { add("same", left[i++]); j++; }
            else if (i < left.length && (j === right.length || table[(i + 1) * width + j] >= table[i * width + j + 1])) add("delete", left[i++]);
            else add("insert", right[j++]);
        }
    }
    add("same", a.slice(endA).join(""));
    return result;
}

function renderDiff() {
    const element = byId("diff");
    const legend = node("div", "diff-legend");
    legend.append(node("span", "legend-delete", "Removed"), node("span", "legend-insert", "Added"));
    element.replaceChildren(legend);
    for (const segment of difference(getText(draft), getText(revision))) {
        if (segment.kind === "same") element.append(document.createTextNode(segment.text));
        else element.append(node(segment.kind === "delete" ? "del" : "ins", null, segment.text));
    }
}

function startRevision() {
    const original = getText(draft);
    state.revisionBase = original;
    setComparing(false);
    setText(revision, original);
    revision.focus();
}

function applyFinding(finding) {
    const original = getText(draft);
    const current = getText(revision);
    if (original.slice(finding.start, finding.end) !== finding.excerpt) {
        message("That passage has changed. Wait for the updated review.", true);
        return;
    }
    // If the revision has changed before this span, its old offsets no longer identify the source passage.
    if (current && (state.revisionBase !== original || current.slice(0, finding.end) !== original.slice(0, finding.end))) {
        message("The revision has other changes in this passage. Apply the replacement manually, or use the current revision as your new draft first.", true);
        return;
    }
    const base = current || original;
    state.revisionBase = original;
    setText(revision, base.slice(0, finding.start) + finding.replacement + base.slice(finding.end));
    setComparing(true);
    message("Applied the local suggestion to your revision. Your draft is unchanged.");
}

async function runModel() {
    const mode = state.mode;
    const original = getText(draft);
    const reference = byId("reference-text").value;
    if (state.running || !original.trim() || !byId("model").value) return;
    state.running = true;
    renderModelControls();
    renderCounts();
    message(mode === "review" ? "Reviewing with your local model. This may take a moment." : "Preparing a revision with your local model. This may take a moment.");
    try {
        const body = {text: original, model: byId("model").value, reference};
        if (mode === "review") {
            const response = await request("/api/review", body);
            if (getText(draft) !== original || byId("reference-text").value !== reference) {
                message("The draft or voice reference changed during review. Run Review again for the current text.", true);
                return;
            }
            state.modelNotes = response.findings;
            renderReview();
            message(`Model review complete. ${plural(response.findings.length, "additional note")} returned.`);
        } else {
            body.mode = byId("rewrite-style").value;
            const revisionAtStart = getText(revision);
            const response = await request("/api/rewrite", body);
            if (getText(revision) !== revisionAtStart) {
                message("The revision changed while the model was working. Your edits have been kept; run Improve again when ready.", true);
                return;
            }
            state.revisionBase = original;
            setText(revision, response.text);
            setComparing(true);
            if (getText(draft) !== original || byId("reference-text").value !== reference) {
                message("The draft or voice reference changed during generation. Review the changes before using this revision.", true);
            } else {
                message("Revision ready. Compare the changes, edit the result, or use it as your draft.");
            }
        }
    } catch (error) {
        message(error.message || "The local model request failed. Your draft is unchanged.", true);
    } finally {
        state.running = false;
        renderModelControls();
        renderCounts();
    }
}

async function copyText(editor) {
    const text = getText(editor);
    if (!text) return;
    try {
        await navigator.clipboard.writeText(text);
        message("Copied to clipboard.");
    } catch {
        // Clipboard permission can be blocked in embedded or non-secure browser contexts.
        message("Clipboard access is unavailable. Select the text and copy it from the editor.", true);
    }
}

function resetRevision() {
    state.revisionBase = null;
    setComparing(false);
    setText(revision, "");
}

function newDraft() {
    setText(draft, "");
    resetRevision();
    message("");
    state.lastExample = null;
    draft.focus();
}

async function loadExamples() {
    try {
        state.examples = await request("/api/examples");
        if (!getText(draft)) selectExample("technical");
    } catch (error) {
        message("Examples could not be loaded. You can still paste a draft.", true);
    }
}

function selectExample(key) {
    if (!state.examples || !state.examples[key]) return;
    if (getText(draft) && getText(draft) !== state.lastExample && !window.confirm("Replace your current draft with this example?")) return;
    setText(draft, state.examples[key]);
    state.lastExample = state.examples[key];
    renderCounts();
    resetRevision();
    message("");
}

document.querySelector(".skip-link").addEventListener("click", (event) => {
    event.preventDefault();
    draft.focus();
});
byId("mode-review").addEventListener("click", () => setMode("review"));
byId("mode-fix").addEventListener("click", () => setMode("fix"));
byId("run-model").addEventListener("click", runModel);
byId("refresh-models").addEventListener("click", refreshModels);
byId("setup-refresh").addEventListener("click", refreshModels);
byId("model").addEventListener("change", renderModelControls);
byId("copy-draft").addEventListener("click", () => copyText(draft));
byId("copy-revision").addEventListener("click", () => copyText(revision));
byId("clear-draft").addEventListener("click", () => { setText(draft, ""); draft.focus(); });
byId("new-draft").addEventListener("click", () => {
    if (getText(draft) && getText(draft) !== state.lastExample && !window.confirm("Clear your current draft and revision?")) return;
    newDraft();
});
byId("example").addEventListener("change", (event) => {
    selectExample(event.target.value);
    event.target.value = "";
});
byId("start-revision").addEventListener("click", startRevision);
byId("compare-revision").addEventListener("click", () => setComparing(!state.comparing));
byId("accept-revision").addEventListener("click", () => {
    const revised = getText(revision);
    if (!revised) return;
    if (state.revisionBase !== null && state.revisionBase !== getText(draft) && !window.confirm("Your draft changed after the revision was created. Replace it with the revision?")) return;
    setText(draft, revised);
    resetRevision();
    message("Revision accepted as your draft.");
});
byId("reference-text").addEventListener("input", () => {
    byId("reference-chars").textContent = `${byId("reference-text").value.length.toLocaleString()} / 4,000 characters`;
    state.modelNotes = null;
    renderReview();
});
draft.on("text-change", scheduleAudit);
revision.on("text-change", () => {
    if (state.revisionBase === null) state.revisionBase = getText(draft);
    if (state.comparing) renderDiff();
    renderCounts();
});

renderModelControls();
renderCounts();
loadExamples();
refreshModels();
