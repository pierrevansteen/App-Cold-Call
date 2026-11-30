"use client";
import { useState, useTransition } from "react";
import { setCallType } from "@/app/actions";
import { SALES_CALL_TYPE } from "@/lib/types";

/** Sélecteur du type d'appel, affiché en chip dans l'en-tête de l'appel. */
export function CallTypePicker({ id, value, types, disabled }: { id: string; value: string | null; types: string[]; disabled?: boolean }) {
  const [current, setCurrent] = useState(value ?? "");
  const [pending, start] = useTransition();
  const options = current && !types.includes(current) ? [...types, current] : types;
  const sales = (current || SALES_CALL_TYPE) === SALES_CALL_TYPE;
  return (
    <label className={`chip cursor-pointer gap-1 ${sales ? "bg-good-bg text-good" : "bg-soft text-ink-2"} ${pending ? "opacity-60" : ""}`} title="Type d'appel">
      <span className="sr-only">Type d&apos;appel</span>
      <select
        value={current}
        disabled={disabled || pending}
        onChange={(e) => {
          const t = e.target.value;
          setCurrent(t);
          start(() => setCallType(id, t));
        }}
        className="cursor-pointer appearance-none bg-transparent pr-1 font-medium outline-none [field-sizing:content]"
      >
        {!current && <option value="">Type à déterminer</option>}
        {options.map((t) => <option key={t} value={t}>{t}</option>)}
      </select>
      <span aria-hidden>▾</span>
    </label>
  );
}
