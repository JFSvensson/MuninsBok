import { Link } from "react-router-dom";

export function VatMappingWarning({ accounts }: { accounts: readonly string[] }) {
  if (accounts.length === 0) return null;
  return (
    <div className="error" role="alert">
      Rapporten är ofullständig. Följande använda konton saknar momskoppling eller kontouppgift:{" "}
      {accounts.join(", ")}. Kontrollera dem i <Link to="/accounts">kontoplanen</Link>.
    </div>
  );
}
