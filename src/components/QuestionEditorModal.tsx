import { useState, type FormEvent } from 'react';
import { Loader2, Plus, Trash2, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  AssessmentRoundType,
  MCQ_OPTION_LABELS,
  SUPPORTED_CODING_LANGUAGES,
  type ApiErrorResponse,
  type QuestionDetailRecruiterDto,
  type QuestionDifficulty,
} from '../shared/types.ts';

interface QuestionEditorModalProps {
  open: boolean;
  organizationId: string;
  initialType: AssessmentRoundType;
  editingQuestion: QuestionDetailRecruiterDto | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

interface HiddenTestDraft {
  input: string;
  expectedOutput: string;
  weight: number;
  timeoutMs: number;
}

export function QuestionEditorModal({
  open,
  organizationId,
  initialType,
  editingQuestion,
  onClose,
  onSaved,
}: QuestionEditorModalProps) {
  const activeType = editingQuestion ? editingQuestion.type : initialType;

  const [title, setTitle] = useState(editingQuestion?.title ?? '');
  const [statement, setStatement] = useState(editingQuestion?.statement ?? '');
  const [topic, setTopic] = useState(editingQuestion?.topic ?? '');
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>(
    editingQuestion?.difficulty ?? 'MEDIUM',
  );
  const [defaultMarks, setDefaultMarks] = useState<number>(
    editingQuestion?.defaultMarks ?? (activeType === AssessmentRoundType.AI_CODING ? 20 : 2),
  );

  // Coding fields
  const [constraints, setConstraints] = useState(editingQuestion?.codingDetails?.constraints ?? '');
  const [inputFormat, setInputFormat] = useState(editingQuestion?.codingDetails?.inputFormat ?? '');
  const [outputFormat, setOutputFormat] = useState(
    editingQuestion?.codingDetails?.outputFormat ?? '',
  );
  const [sampleInput, setSampleInput] = useState(editingQuestion?.codingDetails?.sampleInput ?? '');
  const [sampleOutput, setSampleOutput] = useState(
    editingQuestion?.codingDetails?.sampleOutput ?? '',
  );
  const [supportedLanguages, setSupportedLanguages] = useState<string[]>(
    editingQuestion?.codingDetails?.supportedLanguages ?? ['javascript', 'python'],
  );
  const [starterCode, setStarterCode] = useState<Record<string, string>>(
    editingQuestion?.codingDetails?.starterCode ?? {
      javascript: '// Write your solution here\n',
      python: '# Write your solution here\n',
    },
  );
  const [activeStarterLang, setActiveStarterLang] = useState<string>(
    editingQuestion?.codingDetails?.supportedLanguages?.[0] ?? 'javascript',
  );
  const [hiddenTestCases, setHiddenTestCases] = useState<HiddenTestDraft[]>(
    editingQuestion?.hiddenTestCases && editingQuestion.hiddenTestCases.length > 0
      ? editingQuestion.hiddenTestCases.map((tc) => ({
          input: tc.input,
          expectedOutput: tc.expectedOutput,
          weight: tc.weight,
          timeoutMs: tc.timeoutMs,
        }))
      : [{ input: '', expectedOutput: '', weight: 1, timeoutMs: 2000 }],
  );

  // MCQ fields
  const [options, setOptions] = useState<string[]>(
    editingQuestion?.mcqOptions?.length === 4
      ? editingQuestion.mcqOptions.map((o) => o.text)
      : ['', '', '', ''],
  );
  const [correctOptionIndex, setCorrectOptionIndex] = useState<number>(
    editingQuestion?.answerKey?.correctOptionIndex ?? 0,
  );
  const [explanation, setExplanation] = useState(editingQuestion?.answerKey?.explanation ?? '');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const toggleLanguage = (lang: string) => {
    setSupportedLanguages((prev) => {
      if (prev.includes(lang)) {
        if (prev.length === 1) return prev;
        const next = prev.filter((item) => item !== lang);
        if (activeStarterLang === lang) setActiveStarterLang(next[0]);
        return next;
      }
      return [...prev, lang];
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);

    try {
      const payload =
        activeType === AssessmentRoundType.AI_CODING
          ? {
              type: AssessmentRoundType.AI_CODING,
              title: title.trim(),
              statement: statement.trim(),
              topic: topic.trim(),
              difficulty,
              defaultMarks: Number(defaultMarks),
              constraints: constraints.trim(),
              inputFormat: inputFormat.trim(),
              outputFormat: outputFormat.trim(),
              sampleInput,
              sampleOutput,
              supportedLanguages,
              starterCode: Object.fromEntries(
                supportedLanguages.map((lang) => [lang, starterCode[lang] ?? '']),
              ),
              hiddenTestCases: hiddenTestCases.map((tc) => ({
                input: tc.input,
                expectedOutput: tc.expectedOutput,
                weight: Number(tc.weight),
                timeoutMs: Number(tc.timeoutMs),
              })),
            }
          : {
              type: AssessmentRoundType.MCQ,
              title: title.trim(),
              statement: statement.trim(),
              topic: topic.trim(),
              difficulty,
              defaultMarks: Number(defaultMarks),
              options: options.map((opt) => opt.trim()),
              correctOptionIndex: Number(correctOptionIndex),
              explanation: explanation.trim(),
            };

      const endpoint = editingQuestion
        ? `/api/organizations/${organizationId}/questions/${editingQuestion.id}`
        : `/api/organizations/${organizationId}/questions`;

      const res = await authFetch(endpoint, {
        method: editingQuestion ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      const body = (await res.json()) as { question: QuestionDetailRecruiterDto } | ApiErrorResponse;
      if (!res.ok) {
        throw new Error('error' in body ? body.error.message : 'Unable to save question.');
      }

      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save question.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-3xl max-h-[90vh] flex flex-col border border-border-subtle rounded-xl bg-surface backdrop-blur-md shadow-[0_2px_10px_rgba(2,6,18,0.22)] overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-border-subtle flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-ink-primary">
              {editingQuestion ? 'Edit' : 'New'}{' '}
              {activeType === AssessmentRoundType.AI_CODING ? 'coding question' : 'MCQ question'}
            </h2>
            <p className="text-[11px] text-ink-muted mt-0.5">
              {activeType === AssessmentRoundType.AI_CODING
                ? 'Hidden test cases are stored separately from public candidate problem data.'
                : 'The correct option and explanation are stored separately from public options.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close editor"
            className="p-1.5 rounded-md text-ink-muted hover:text-ink-primary hover:bg-surface-elevated cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor="q-title" className="block text-xs font-medium text-ink-secondary">
                Title
              </label>
              <input
                id="q-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  activeType === AssessmentRoundType.AI_CODING
                    ? 'Two Sum Indices'
                    : 'Time Complexity of Binary Search'
                }
                className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="q-topic" className="block text-xs font-medium text-ink-secondary">
                Topic
              </label>
              <input
                id="q-topic"
                type="text"
                required
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="Algorithms"
                className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <label htmlFor="q-diff" className="block text-xs font-medium text-ink-secondary">
                  Difficulty
                </label>
                <select
                  id="q-diff"
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty)}
                  className="w-full px-2 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary"
                >
                  <option value="EASY">EASY</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="HARD">HARD</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="q-marks" className="block text-xs font-medium text-ink-secondary">
                  Marks
                </label>
                <input
                  id="q-marks"
                  type="number"
                  min={1}
                  max={500}
                  required
                  value={defaultMarks}
                  onChange={(e) => setDefaultMarks(Number(e.target.value))}
                  className="w-full px-2 py-2 text-xs font-mono tabular-nums rounded-md border border-border-subtle bg-canvas text-ink-primary"
                />
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="q-statement" className="block text-xs font-medium text-ink-secondary">
              {activeType === AssessmentRoundType.AI_CODING
                ? 'Problem statement'
                : 'Question statement'}
            </label>
            <textarea
              id="q-statement"
              required
              rows={4}
              value={statement}
              onChange={(e) => setStatement(e.target.value)}
              placeholder={
                activeType === AssessmentRoundType.AI_CODING
                  ? 'Describe the problem clearly with requirements and edge cases.'
                  : 'Enter the multiple-choice question prompt.'
              }
              className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary resize-y"
            />
          </div>

          {activeType === AssessmentRoundType.AI_CODING ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="q-input-fmt" className="block text-xs font-medium text-ink-secondary">
                    Input format
                  </label>
                  <textarea
                    id="q-input-fmt"
                    rows={2}
                    value={inputFormat}
                    onChange={(e) => setInputFormat(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary resize-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="q-output-fmt" className="block text-xs font-medium text-ink-secondary">
                    Output format
                  </label>
                  <textarea
                    id="q-output-fmt"
                    rows={2}
                    value={outputFormat}
                    onChange={(e) => setOutputFormat(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary resize-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="q-constraints" className="block text-xs font-medium text-ink-secondary">
                    Constraints
                  </label>
                  <textarea
                    id="q-constraints"
                    rows={2}
                    value={constraints}
                    onChange={(e) => setConstraints(e.target.value)}
                    placeholder="1 <= n <= 10^5"
                    className="w-full px-3 py-2 text-xs font-mono rounded-md border border-border-subtle bg-canvas text-ink-primary resize-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="q-sample-in" className="block text-xs font-medium text-ink-secondary">
                    Sample input (public)
                  </label>
                  <textarea
                    id="q-sample-in"
                    rows={2}
                    value={sampleInput}
                    onChange={(e) => setSampleInput(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-md border border-border-subtle bg-canvas text-ink-primary resize-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="q-sample-out" className="block text-xs font-medium text-ink-secondary">
                    Sample output (public)
                  </label>
                  <textarea
                    id="q-sample-out"
                    rows={2}
                    value={sampleOutput}
                    onChange={(e) => setSampleOutput(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-md border border-border-subtle bg-canvas text-ink-primary resize-none"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-ink-secondary">Supported languages</div>
                <div className="flex flex-wrap gap-2">
                  {SUPPORTED_CODING_LANGUAGES.map((lang) => {
                    const selected = supportedLanguages.includes(lang);
                    return (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => toggleLanguage(lang)}
                        className={`px-3 py-1.5 text-xs font-mono rounded-md border transition-colors cursor-pointer ${
                          selected
                            ? 'border-accent bg-accent/15 text-ink-primary'
                            : 'border-border-subtle bg-canvas text-ink-muted hover:text-ink-primary'
                        }`}
                      >
                        {lang}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-ink-secondary">Starter code</span>
                  <div className="flex flex-wrap gap-1">
                    {supportedLanguages.map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => setActiveStarterLang(lang)}
                        className={`px-2.5 py-1 text-[11px] font-mono rounded cursor-pointer ${
                          activeStarterLang === lang
                            ? 'bg-surface-elevated text-ink-primary'
                            : 'text-ink-muted hover:text-ink-primary'
                        }`}
                      >
                        {lang}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={4}
                  value={starterCode[activeStarterLang] ?? ''}
                  onChange={(e) =>
                    setStarterCode((prev) => ({
                      ...prev,
                      [activeStarterLang]: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2 text-xs font-mono rounded-md border border-border-subtle bg-canvas text-ink-primary resize-y"
                />
              </div>

              <div className="space-y-3 border-t border-border-subtle pt-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-semibold text-ink-primary">
                      Hidden test cases (confidential)
                    </h3>
                    <p className="text-[11px] text-ink-muted">
                      Stored separately and excluded from candidate API responses.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setHiddenTestCases((prev) => [
                        ...prev,
                        { input: '', expectedOutput: '', weight: 1, timeoutMs: 2000 },
                      ])
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-border-subtle bg-canvas hover:bg-surface-elevated text-ink-primary cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add test case</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {hiddenTestCases.map((tc, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-md border border-border-subtle bg-canvas space-y-2.5"
                    >
                      <div className="flex items-center justify-between text-[11px] text-ink-muted">
                        <span className="font-mono tabular-nums">Hidden case {idx + 1}</span>
                        {hiddenTestCases.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setHiddenTestCases((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="inline-flex items-center gap-1 text-red-400 hover:text-red-300 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <textarea
                          rows={2}
                          placeholder="Stdin input"
                          value={tc.input}
                          onChange={(e) =>
                            setHiddenTestCases((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, input: e.target.value } : row,
                              ),
                            )
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded border border-border-subtle bg-surface text-ink-primary resize-none"
                        />
                        <textarea
                          rows={2}
                          placeholder="Expected stdout output"
                          value={tc.expectedOutput}
                          onChange={(e) =>
                            setHiddenTestCases((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, expectedOutput: e.target.value } : row,
                              ),
                            )
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded border border-border-subtle bg-surface text-ink-primary resize-none"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <label className="flex items-center gap-2 text-[11px] text-ink-muted">
                          <span>Weight</span>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={tc.weight}
                            onChange={(e) =>
                              setHiddenTestCases((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, weight: Number(e.target.value) } : row,
                                ),
                              )
                            }
                            className="w-20 px-2 py-1 text-xs font-mono tabular-nums rounded border border-border-subtle bg-surface text-ink-primary"
                          />
                        </label>
                        <label className="flex items-center gap-2 text-[11px] text-ink-muted">
                          <span>Timeout (ms)</span>
                          <input
                            type="number"
                            min={200}
                            max={15000}
                            value={tc.timeoutMs}
                            onChange={(e) =>
                              setHiddenTestCases((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, timeoutMs: Number(e.target.value) } : row,
                                ),
                              )
                            }
                            className="w-24 px-2 py-1 text-xs font-mono tabular-nums rounded border border-border-subtle bg-surface text-ink-primary"
                          />
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-4 border-t border-border-subtle pt-4">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-ink-primary">
                  Four options (select exactly one correct answer)
                </div>
                <div className="space-y-2.5">
                  {MCQ_OPTION_LABELS.map((label, idx) => (
                    <div key={label} className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="correct-option"
                        id={`opt-radio-${idx}`}
                        checked={correctOptionIndex === idx}
                        onChange={() => setCorrectOptionIndex(idx)}
                        className="accent-[#10B981] cursor-pointer"
                        aria-label={`Mark option ${label} as correct`}
                      />
                      <span className="text-xs font-mono font-medium text-ink-muted w-4">
                        {label}
                      </span>
                      <input
                        type="text"
                        required
                        value={options[idx] ?? ''}
                        onChange={(e) =>
                          setOptions((prev) =>
                            prev.map((opt, i) => (i === idx ? e.target.value : opt)),
                          )
                        }
                        placeholder={`Option ${label} text`}
                        className="flex-1 px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary"
                      />
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-ink-muted">
                  Correct answer key is stored confidentially in mcq_answer_keys (selected:{' '}
                  {MCQ_OPTION_LABELS[correctOptionIndex]}).
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="q-explanation" className="block text-xs font-medium text-ink-secondary">
                  Explanation (confidential)
                </label>
                <textarea
                  id="q-explanation"
                  rows={2}
                  value={explanation}
                  onChange={(e) => setExplanation(e.target.value)}
                  placeholder="Why the selected option is correct"
                  className="w-full px-3 py-2 text-xs rounded-md border border-border-subtle bg-canvas text-ink-primary resize-none"
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-border-subtle">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-md border border-border-subtle text-ink-secondary hover:text-ink-primary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold rounded-md bg-accent hover:bg-accent-hover text-accent-ink disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              <span>{editingQuestion ? 'Save changes' : 'Create question'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
