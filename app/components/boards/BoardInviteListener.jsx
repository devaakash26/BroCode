"use client";

import { useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import useSocket from "@/app/hooks/useSocket";
import { playRing } from "@/app/components/playground/callAudio";
import Glass, { BrandTile } from "./Glass";

/** Shows a "join board" card anywhere in the app when someone invites you live. */
export default function BoardInviteListener() {
  const router = useRouter();
  const pathname = usePathname();
  const { status } = useSession();
  const { socket, isConnected } = useSocket();

  useEffect(() => {
    if (!socket || !isConnected || status !== "authenticated") return undefined;
    const onInvite = ({ boardId, title, from, inCall }) => {
      if (pathname === `/boards/${boardId}`) return;
      playRing();
      toast.custom(
        (t) =>
          // Glass can't fade (that would switch its blur off), so it just goes.
          t.visible && (
            <div
              className="lg-ui"
              role="alertdialog"
              aria-label="Board invite"
              data-testid="board-invite"
            >
              <Glass
                lens
                deep
                className="lg-pop flex w-[340px] gap-4 rounded-[26px] p-5"
              >
                <BrandTile className="h-10 w-10 rounded-xl text-lg" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">
                    {from?.name || "Someone"} is inviting you
                  </p>
                  <p className="mt-0.5 truncate text-xs lg-soft">
                    to the board “{title}”
                  </p>
                  {inCall > 0 && (
                    <p className="mt-1.5 flex items-center gap-1.5 text-xs lg-soft">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />{" "}
                      {inCall} in a call there now
                    </p>
                  )}
                  <div className="mt-4 flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        toast.dismiss(t.id);
                        router.push(`/boards/${boardId}`);
                      }}
                      className="rounded-full lg-on px-4 py-2 text-xs font-semibold"
                    >
                      Join now
                    </button>
                    <button
                      type="button"
                      onClick={() => toast.dismiss(t.id)}
                      className="rounded-full px-4 py-2 text-xs font-medium lg-soft lg-hover"
                    >
                      Not now
                    </button>
                  </div>
                </div>
              </Glass>
            </div>
          ),
        {
          id: `board-invite-${boardId}`,
          duration: 30_000,
          position: "top-right",
        },
      );
    };
    socket.on("board:invited", onInvite);
    return () => socket.off("board:invited", onInvite);
  }, [socket, isConnected, status, pathname, router]);

  return null;
}
