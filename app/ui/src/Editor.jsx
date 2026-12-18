import React, { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from "react";
import Quill from "quill";
import "quill/dist/quill.core.css";

const Delta = Quill.import("delta");
function textOf(editor) {
    return editor.getText().slice(0, -1);
}

export const Editor = forwardRef(function Editor({ id, label, value, onChange, placeholder, hidden }, ref) {
    const host = useRef(null);
    const editor = useRef(null);
    const change = useRef(onChange);
    change.current = onChange;

    useLayoutEffect(() => {
        const instance = new Quill(host.current, {
            theme: null, formats: [], placeholder,
            modules: { toolbar: false },
        });
        editor.current = instance;
        instance.root.setAttribute("role", "textbox");
        instance.root.setAttribute("aria-multiline", "true");
        instance.root.setAttribute("aria-labelledby", label);
        instance.root.setAttribute("spellcheck", "true");
        const paste = event => {
            if (!event.clipboardData) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            const text = event.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
            const range = instance.getSelection(true) || { index: instance.getLength() - 1, length: 0 };
            instance.updateContents(new Delta().retain(range.index).delete(range.length).insert(text), "user");
            instance.setSelection(range.index + text.length, 0, "silent");
        };
        const changed = () => change.current(textOf(instance));
        instance.root.addEventListener("paste", paste, true);
        instance.on("text-change", changed);
        return () => {
            instance.off("text-change", changed);
            instance.root.removeEventListener("paste", paste, true);
            editor.current = null;
            host.current?.replaceChildren();
        };
    }, [label, placeholder]);

    useEffect(() => {
        if (editor.current && textOf(editor.current) !== value) {
            editor.current.setContents(new Delta().insert(value + "\n"), "silent");
        }
    }, [value]);

    useImperativeHandle(ref, () => ({
        focus() {
            editor.current?.focus();
        },
        select(start, end) {
            editor.current?.root.scrollIntoView({ block: "nearest" });
            editor.current?.setSelection(start, Math.max(0, end - start), "user");
        },
    }), []);
    return <div className="editor" id={id} ref={host} hidden={hidden} />;
});
