import { FiDownload } from 'react-icons/fi';

export default function ExportButton({ onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-11 items-center gap-2 rounded-[10px] border border-ink-200 bg-surface px-3.5 text-sm font-semibold text-ink-800 hover:border-ink-300 hover:bg-ink-50"
    >
      <FiDownload size={14} aria-hidden="true" />
      Export to Excel
    </button>
  );
}
