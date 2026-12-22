"use client";

import React, { cloneElement, isValidElement, useId } from "react";

import { Input } from "@geiger/ui/input";
import { SelectTrigger } from "@geiger/ui/select";
import { Switch } from "@geiger/ui/switch";
import { Textarea } from "@geiger/ui/textarea";

// Controls a <label> can point at; a wrapper that forwards id and aria props to one opts in with `takesFieldId = true`.
const LABELABLE = new Set([Input, Textarea, SelectTrigger, Switch, "input", "textarea", "select"]);

// Puts `props` on the first labelable control in a tree, keeping anything it already sets. Returns [tree, control id] or null.
function linkControl(node, props) {
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i += 1) {
      const linked = linkControl(node[i], props);
      if (linked) return [node.map((child, j) => (j === i ? linked[0] : child)), linked[1]];
    }
    return null;
  }
  // A nested field row labels its own control.
  if (!isValidElement(node) || node.type?.linksField) return null;
  if (LABELABLE.has(node.type) || node.type?.takesFieldId) {
    const missing = Object.fromEntries(Object.entries(props).filter(([key]) => node.props[key] === undefined));
    return [cloneElement(node, missing), node.props.id ?? props.id];
  }
  const linked = linkControl(node.props.children, props);
  return linked ? [cloneElement(node, undefined, ...[].concat(linked[0])), linked[1]] : null;
}

// Ties a field row's label, note and error to the control inside it. With no single control to point at, the row becomes a named group.
export function useFieldLink({ label, note, invalid, htmlFor, children }) {
  const autoId = useId();
  const noteId = `${autoId}-note`;
  const linked = linkControl(children, {
    id: htmlFor ?? autoId,
    ...(note ? { "aria-describedby": noteId } : null),
    ...(invalid ? { "aria-invalid": true } : null),
  });
  if (linked) return { controlId: linked[1], noteId, body: [].concat(linked[0]) };
  return {
    controlId: htmlFor,
    noteId,
    body: [
      <div key="group" role="group" aria-label={typeof label === "string" ? label : undefined} className="contents">
        {children}
      </div>,
    ],
  };
}

// Names a row's control after the row's title, for layouts where the title isn't a <label>.
export function nameControl(control, name) {
  if (typeof name !== "string") return control;
  return linkControl(control, { "aria-label": name })?.[0] ?? control;
}
