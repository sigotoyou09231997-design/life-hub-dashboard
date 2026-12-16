import { Link } from "react-router-dom";
import { Mail } from "lucide-react";
import type { SyncedEmail } from "../../types";
import { avatarColor, avatarInitial, parseSender } from "../../lib/gmail";
import { formatGmailTimestamp } from "../../lib/date";
import { Sheet } from "../ui/Sheet";

interface Props {
  open: boolean;
  onClose: () => void;
  /** いちばん新しい、まだ手を付けていないメール。 */
  email: SyncedEmail | null;
  /** まだ手を付けていないメールの数(2通以上なら、受信トレイへの入口も出す)。 */
  count: number;
}

/**
 * ホームの「気になること」のメールの行を押すと、下から出るシート(2026-12-17)。
 * 画面を移らずに、差出人・題・書き出しまで読める。返信はメールの画面で(「開いて返信する」)。
 */
export function HomeMailSheet({ open, onClose, email, count }: Props) {
  const sender = email ? parseSender(email.from) : null;
  return (
    <Sheet open={open} onClose={onClose} title="メール" compact>
      {email && sender && (
        <div className="hm-mail">
          <div className="hm-mail__head">
            <span className={`hm-mail__avatar ${avatarColor(sender.email)}`} aria-hidden="true">
              {avatarInitial(sender.name)}
            </span>
            <span className="hm-mail__who">
              <strong>{sender.name}</strong>
              <small>{email.subject || "(件名なし)"}</small>
            </span>
            <time>{formatGmailTimestamp(email.receivedAt)}</time>
          </div>
          {email.snippet && <p className="hm-mail__body">{email.snippet}</p>}
          <div className="hm-mail__keys">
            <Link to={`/gmail/mail/${email.id}`} className="hm-key hm-key--primary" onClick={onClose}>
              <Mail size={16} strokeWidth={2.2} aria-hidden="true" />
              開いて返信する
            </Link>
            <button type="button" className="hm-key" onClick={onClose}>
              あとで
            </button>
          </div>
          {count > 1 && (
            <Link to="/gmail" className="hm-mail__all" onClick={onClose}>
              未処理のメール {count}通をすべて見る
            </Link>
          )}
        </div>
      )}
    </Sheet>
  );
}
