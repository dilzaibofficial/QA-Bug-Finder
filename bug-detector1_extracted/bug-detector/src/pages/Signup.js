import { Navigate } from "react-router-dom";

// The signup form now lives inside the sliding login/signup card at "/" —
// this keeps /signup working as a direct/bookmarked link without a second,
// separately-mounted auth screen (which would break the slide animation).
function Signup() {
  return <Navigate to="/" state={{ mode: "signup" }} replace />;
}

export default Signup;
