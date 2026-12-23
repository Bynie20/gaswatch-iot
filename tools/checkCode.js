const { getGaswatchContract } = require("../src/contractClient");

async function main() {
  const { provider, contract } = getGaswatchContract({ readOnly: true });
  const code = await provider.getCode(contract.address);

  console.log("Contract:", contract.address);
  console.log("Code length:", code.length);
  console.log(
    code === "0x"
      ? "ERROR: No contract at this address (redeploy after Hardhat node restart)"
      : "OK: Contract bytecode exists"
  );
}

main().catch((e) => {
  console.error("Error:", e.message || e);
  process.exit(1);
});
