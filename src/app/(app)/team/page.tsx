import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getBoardTasks, getContext, getVisibleSupervisors } from "@/lib/data";
import { BOARD_VIEWS, type BoardView } from "@/lib/dates";
import { isManagement } from "@/lib/types";
import { BoardToolbar } from "@/components/board/board-view";
import { TeamBoard } from "@/components/board/team-board";

export default async function TeamPage({ searchParams }: PageProps<"/team">) {
  const sp = await searchParams;
  const { me } = await getContext();
  if (!isManagement(me.role)) redirect("/board");
  const supervisors = await getVisibleSupervisors();
  const view = (BOARD_VIEWS.some((v) => v.key === sp.view) ? sp.view : "today") as BoardView;
  // same task rows as the supervisor boards: no copies for management
  const tasks = await getBoardTasks(supervisors.map((s) => s.id), view);
  return (
    <Suspense>
      <BoardToolbar showMode={false} />
      <TeamBoard tasks={tasks} />
    </Suspense>
  );
}
