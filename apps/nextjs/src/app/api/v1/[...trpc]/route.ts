import { handleRestRequestAsync } from "../../_rest";
import { withApiKey } from "../../_session";

const handlerAsync = withApiKey(handleRestRequestAsync);

export {
  handlerAsync as DELETE,
  handlerAsync as GET,
  handlerAsync as PATCH,
  handlerAsync as POST,
  handlerAsync as PUT,
};
