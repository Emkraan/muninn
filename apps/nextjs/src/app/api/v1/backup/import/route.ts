import { withApiKey } from "../../../_session";
import { restoreBackupAsync } from "../../../backup/import/_import";

export const POST = withApiKey(restoreBackupAsync);
