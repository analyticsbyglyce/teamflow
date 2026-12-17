import { Suspense } from "react";
import { getBoardTasks, getContext, getVisibleSupervisors } from "@/lib/data";
import type { BoardView as View } from "@/lib/dates";
import { BOARD_VIEWS } from "@/lib/dates";
import { isManagement } from "@/lib/types";
import { BoardToolbar, BoardView } from "@/components/board/board-view";
import { PersonSwitcher } from "@/components/person-switcher";

export default async function BoardPage({ searchParams }: PageProps<"/board">) {
  const sp = await searchParams;
  const { me } = await getContext();
  const supervisors = await getVisibleSupervisors();
  const requested = typeof sp.user === "string" ? sp.user : me.id;
  // management may open any supervisor they can see; everyone else only their own board
  const userId =
    requested !== me.id && isManagement(me.role) && supervisors.some((s) => s.id === requested) ? requested : me.id;
  const view = (BOARD_VIEWS.some((v) => v.key === sp.view) ? sp.view : "today") as View;
  const tasks = await getBoardTasks([userId], view);
  return (
    <div>
      {isManagement(me.role) && (
        <div className="mb-3">
          <PersonSwitcher current={userId} />
        </div>
      )}
      <Suspense>
        <BoardToolbar />
        <BoardView tasks={tasks} showAssignee={false} defaultAssignee={userId} />
      </Suspense>
    </div>
  );
}
