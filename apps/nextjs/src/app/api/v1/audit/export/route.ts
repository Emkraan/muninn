import { withApiKey } from "../../../_session";
import { exportAuditLogAsync } from "../../../audit/export/_export";

export const GET = withApiKey(exportAuditLogAsync);
