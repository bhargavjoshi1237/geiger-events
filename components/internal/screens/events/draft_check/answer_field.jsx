"use client";

import React from "react";

import { EventDatePicker } from "../date_time_fields";

// The control for an answer that can be given right in the checklist; each returns the event columns to save.
export function AnswerField({ item, onAnswer }) {
  if (item.input === "date") return <EventDatePicker value="" onChange={(date) => onAnswer({ date })} />;
  return null;
}
