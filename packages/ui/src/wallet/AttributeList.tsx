export interface Attribute {
  name: string;
  value: string;
}

/** Credential attributes as a definition list. */
export function AttributeList({attributes}: {attributes: Attribute[]}) {
  return (
    <dl className="divide-y divide-border rounded-md border border-border bg-surface">
      {attributes.map(({name, value}) => (
        <div key={name} className="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:justify-between sm:gap-4">
          <dt className="text-sm text-fg-muted">{name}</dt>
          <dd className="break-words text-base text-fg sm:text-right">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
