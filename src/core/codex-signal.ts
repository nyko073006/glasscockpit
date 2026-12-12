import { parseSignal, type ParsedSignal } from "./attention";
import { isUuid } from "./session-model";

export const CODEX_SIGNAL_PATH = "GLASSCOCKPIT_CODEX_SIGNAL";
export const CODEX_SIGNAL_CWD = "GLASSCOCKPIT_CODEX_CWD";
export const CODEX_SIGNAL_POLL_MS = 300;

// Codex speichert das Vertrauen je Hook-Definition. Der Befehl enthält deshalb keine Pfade dieser PTY.
const SCRIPT = String.raw`
use Fcntl qw(O_WRONLY O_APPEND O_NOFOLLOW O_NONBLOCK);
my $d = eval { decode_json(do { local $/; <STDIN> }) };
exit 0 unless ref($d) eq "HASH";
my ($event, $id, $cwd, $transcript, $source, $tool) = @$d{qw(hook_event_name session_id cwd transcript_path source tool_name)};
exit 0 unless defined $ENV{GLASSCOCKPIT_CODEX_SIGNAL} && defined $ENV{GLASSCOCKPIT_CODEX_CWD};
exit 0 unless defined $cwd && Encode::encode_utf8($cwd) eq $ENV{GLASSCOCKPIT_CODEX_CWD};
exit 0 unless defined $id && $id =~ /\A[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\z/i;
exit 0 unless defined $transcript && $transcript =~ m{\A/.*-\Q$id\E\.jsonl\z}is;
# PermissionRequest has no tool_use_id in Codex 0.175. Match shell approvals by command.
# Hash the identifier with the per-process path. Tool arguments are never written to disk.
my $key;
if ($tool && $tool eq "request_user_input" && $d->{tool_use_id}) {
  $key = $d->{tool_use_id};
} elsif ($tool && ref($d->{tool_input}) eq "HASH" && defined $d->{tool_input}->{command} && !ref($d->{tool_input}->{command})) {
  $key = $d->{tool_input}->{command};
}
my $call = defined $key
  ? sha256_hex($ENV{GLASSCOCKPIT_CODEX_SIGNAL} . Encode::encode_utf8(join("\\0", $d->{turn_id} // "", $tool, $key)))
  : undef;
my $signal;
if ($event eq "SessionStart") {
  exit 0 unless ($source // "") =~ /\A(?:startup|resume|clear|fork)\z/;
  $signal = "session:" . lc($id);
} elsif ($event eq "PermissionRequest" || ($event eq "PreToolUse" && ($tool // "") eq "request_user_input")) {
  $signal = "question:" . ($call // "unknown");
} elsif ($event eq "PostToolUse" && defined $call) {
  $signal = "answered:" . $call;
} elsif ($event eq "UserPromptSubmit") {
  $signal = "busy";
} elsif ($event eq "Stop") {
  $signal = "done";
} elsif ($event eq "Interrupt") {
  $signal = "idle";
}
exit 0 unless defined $signal;
sysopen(my $fh, $ENV{GLASSCOCKPIT_CODEX_SIGNAL}, O_WRONLY | O_APPEND | O_NOFOLLOW | O_NONBLOCK) or exit 0;
exit 0 unless -f $fh;
syswrite($fh, lc($id) . "\tcockpit:" . $signal . "\n");
exit 0;
`;

export function codexHookArgs(handoffHook?: string, receiveHandoff = false): string[] {
  const command = "exec /usr/bin/perl -MJSON::PP -MEncode -MDigest::SHA=sha256_hex -e '" + SCRIPT + "'";
  const hook = `hooks=[{type="command",command=${JSON.stringify(command)}}]`;
  const extra = (event: string) => handoffHook && (event === "SessionStart" || (receiveHandoff && event === "UserPromptSubmit"))
    ? `,{hooks=[{type="command",command=${JSON.stringify(handoffHook)}}]}` : "";
  return [
    "--no-daemon",
    ...["SessionStart", "UserPromptSubmit", "PermissionRequest", "Stop", "Interrupt", "PostToolUse"]
      .flatMap(event => ["-c", `hooks.${event}=[{${hook}}${extra(event)}]`]),
    "-c", `hooks.PreToolUse=[{matcher="^request_user_input$",${hook}}]`,
  ];
}

export type CodexSignal = ParsedSignal | { kind: "idle" };

/** Identität und offene Fragen gehören zur PTY, auch bei mehreren Views. */
export class CodexSignalStream {
  private id: string | null = null;
  private readonly questions = new Set<string>();

  read(line: string): CodexSignal | null {
    const [id, payload, extra] = line.split("\t");
    if (extra !== undefined || !isUuid(id) || !payload?.startsWith("cockpit:") || payload.includes(";")) return null;
    const normalized = id.toLowerCase();
    const parsed = parseSignal(payload);
    if (parsed?.kind === "session") {
      if (parsed.id !== normalized || normalized === this.id) return null;
      this.id = normalized;
      this.questions.clear();
      return parsed;
    }
    if (normalized !== this.id) return null;
    const question = /^cockpit:question:([a-f0-9]{64}|unknown)$/.exec(payload);
    if (question) {
      const first = this.questions.size === 0;
      this.questions.add(question[1]);
      return first ? { kind: "activity", signal: "question" } : null;
    }
    const answer = /^cockpit:answered:([a-f0-9]{64})$/.exec(payload);
    if (answer) {
      return this.questions.delete(answer[1]) && this.questions.size === 0 ? { kind: "activity", signal: "busy" } : null;
    }
    if (payload === "cockpit:idle") {
      this.questions.clear();
      return { kind: "idle" };
    }
    if (parsed?.kind === "activity" && parsed.signal !== "question") {
      this.questions.clear();
      return parsed;
    }
    return null;
  }
}
