import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import api from "../api/axios";
import ThreeDCard from "../components/ThreeDCard";
import Loader from "../components/Loader";

export default function VerifyEmail() {
  const { token } = useParams();
  const [state, setState] = useState("checking"); // checking | success | error
  const [message, setMessage] = useState("");

  useEffect(() => {
    api
      .get(`/auth/verify-email/${token}`)
      .then((res) => {
        setState("success");
        setMessage(res.data.message);
      })
      .catch((err) => {
        setState("error");
        setMessage(err.friendlyMessage || "This verification link is invalid or has expired.");
      });
  }, [token]);

  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-6 py-20">
      <ThreeDCard className="w-full p-8 text-center">
        <h1 className="section-title mb-4">Email verification</h1>
        {state === "checking" && <Loader label="Verifying..." />}
        {state === "success" && <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{message}</p>}
        {state === "error" && <p className="rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-600">{message}</p>}
        <Link to="/" className="btn-secondary mt-6 inline-block">
          Go to homepage
        </Link>
      </ThreeDCard>
    </div>
  );
}
