"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { unpacked } from "@/lib/grapher/project/share";
import { Session } from "@/lib/grapher/runtime/session";
import { graphs, useGraphs, useShellTheme } from "@/lib/store/graphs";
import { showToast } from "@/lib/store/ui";
import { useTheme } from "@/lib/theme/store";
import { Message } from "@/components/shell/home-route";
import { Button } from "@/components/ui/button";
import { createBoard, type Board } from "./board";
import { graphPath } from "./paths";
import { Workspace } from "./workspace";

type Open = { status: "opening" } | { status: "open"; session: Session; board: Board } | { status: "missing" | "damaged" | "failed" };

export function GraphRoute({ graphId }: { graphId: string }) {
  return graphId === "shared" ? <SharedGraph /> : <OneGraph key={graphId} id={graphId} />;
}

function OneGraph({ id }: { id: string }) {
  const status = useGraphs((s) => s.status);
  const [open, setOpen] = useState<Open>({ status: "opening" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (status !== "ready") return;
    let isGone = false;
    let session: Session | null = null;
    let isHeld = false;
    graphs.acquire(id).then((opened) => {
      if (typeof opened === "string") {
        if (!isGone) setOpen({ status: opened });
        return;
      }
      if (isGone) return graphs.release(id);
      isHeld = true;
      session = new Session(opened.store);
      if (opened.skipped > 0) showToast(opened.skipped === 1 ? "One damaged line couldn’t be opened and was left out." : `${opened.skipped} damaged lines couldn’t be opened and were left out.`);
      setOpen({ status: "open", session, board: createBoard() });
    }, (error: unknown) => {
      console.error("Could not open a graph", error);
      if (!isGone) setOpen({ status: "failed" });
    });
    return () => {
      isGone = true;
      session?.settle();
      session?.dispose();
      if (isHeld) graphs.release(id);
      setOpen({ status: "opening" });
    };
  }, [id, status, attempt]);
  const session = open.status === "open" ? open.session : null;
  useEffect(() => {
    if (!session) return;
    const wear = () => useShellTheme.setState({ theme: session.store.graph.settings.theme });
    const follow = () => session.wear(useTheme.getState().theme);
    wear();
    follow();
    const stops = [session.store.api.subscribe(wear), useTheme.subscribe(follow)];
    return () => stops.forEach((stop) => stop());
  }, [session]);

  if (status === "error" || open.status === "failed") {
    return (
      <Message title="This graph couldn’t be opened">
        <p>The browser’s storage didn’t answer. Nothing has been changed or deleted.</p>
        <Button className="mt-5" onClick={() => {
          setOpen({ status: "opening" });
          if (status === "error") void graphs.load();
          setAttempt((n) => n + 1);
        }}>Try again</Button>
      </Message>
    );
  }
  if (open.status === "missing") return <NotHere>It may have been deleted, or it may be stored in a different browser.</NotHere>;
  if (open.status === "damaged") return <NotHere>What was stored for it is damaged. It has been left in place.</NotHere>;
  if (open.status !== "open") return <p role="status" className="sr-only">Opening the graph</p>;
  return <Workspace session={open.session} board={open.board} />;
}
function NotHere({ children }: { children: string }) {
  const router = useRouter();
  return (
    <Message title="This graph isn’t here">
      <p>{children}</p>
      <Button className="mt-5" onClick={() => router.push(graphPath(graphs.create()))}>New graph</Button>
    </Message>
  );
}

/** A graph that came in a link. It is kept as a new graph, so the link can be opened again without undoing anything. */
function SharedGraph() {
  const router = useRouter();
  const status = useGraphs((s) => s.status);
  const [isBroken, setIsBroken] = useState(false);
  useEffect(() => {
    if (status !== "ready") return;
    let isGone = false;
    void unpacked(location.hash.slice(1)).then((read) => {
      if (isGone) return;
      if (!read) return setIsBroken(true);
      if (read.skipped > 0) showToast("Some lines couldn’t be read and were left out.");
      router.replace(graphPath(graphs.create(read.graph)));
    });
    return () => {
      isGone = true;
    };
  }, [router, status]);
  if (!isBroken) return <p role="status" className="sr-only">Opening the graph</p>;
  return (
    <Message title="This link doesn’t hold a graph">
      <p>It may have been cut short when it was copied. Ask for it again, or for the graph as a file.</p>
      <Button className="mt-5" onClick={() => router.push("/")}>Open your notebooks</Button>
    </Message>
  );
}
