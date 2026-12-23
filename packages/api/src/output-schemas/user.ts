import { z } from "zod/v4";

export const getTourStatusOutput = z.object({ completedManageTour: z.boolean(), completedBoardTour: z.boolean() });
