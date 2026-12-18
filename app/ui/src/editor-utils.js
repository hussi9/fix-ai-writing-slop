export async function request(path, body, signal) {
    const options = { signal };
    if (body !== undefined) {
        options.method = "POST";
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify(body);
    }
    const response = await fetch(path, options);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "The local request failed.");
    return result;
}

export function wordCount(text) {
    return (text.match(/[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu) || []).length;
}

export function plural(count, label) {
    return `${count.toLocaleString()} ${label}${count === 1 ? "" : "s"}`;
}

export function summarize(audit) {
    if (!audit) return null;
    const style = audit.findings.filter(item => item.kind.startsWith("style:")).length;
    const terms = Object.entries(audit.profile.terms).sort((a,b) => b[1].count - a[1].count || a[0].localeCompare(b[0]));
    return { style, artifacts: audit.findings.length - style, occurrences: terms.reduce((sum, [,v]) => sum + v.count, 0), terms };
}

function tokenise(text) {
    return text.match(/\s+|[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*|[^\s]/gu) || [];
}

// Word-level LCS with a bounded table; very long drafts use a common-prefix/suffix comparison.
export function difference(original, revised) {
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
