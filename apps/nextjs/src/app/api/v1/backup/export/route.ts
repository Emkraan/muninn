import { withApiKey } from "../../../_session";
import { exportBackupAsync } from "../../../backup/export/_export";

export const GET = withApiKey(exportBackupAsync);
