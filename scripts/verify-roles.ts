/**
 * 链上角色权限验证脚本
 * 验证部署在 BSC Testnet 上的各合约角色配置是否正确
 */
import { ethers } from "hardhat";

const ADDRESSES = {
    Config: "0x9f839C36146c0c8867c2E36E33EA5A024be38e31",
    VaultManager: "0x9214D7f7b532E0fa1e6aFF7a0a6d3b6CE0754454",
    OptionsCore: "0x78F4600D6963044cCE956DC2322A92cB58142129",
    OptionsSettlement: "0x9B987C29b377F5112Aa5C51773ec9e79374C37bc",
    FeedProtocol: "0x3ADc2a24943d3B9ADd5570A7ad2035Ef547c6E45",
    SeatManager: "0xB364f37b3fD3e1f373907478e532449b4bA09343",
    PointsManager: "0x22074e05314c3A20cdD40C8D127E8306dc919dEC",
};

const ROLE_HASHES = {
    DEFAULT_ADMIN: ethers.ZeroHash,
    DAO_ROLE: ethers.keccak256(ethers.toUtf8Bytes("DAO_ROLE")),
    OPERATOR_ROLE: ethers.keccak256(ethers.toUtf8Bytes("OPERATOR_ROLE")),
    GUARDIAN_ROLE: ethers.keccak256(ethers.toUtf8Bytes("GUARDIAN_ROLE")),
    VAULT_OPERATOR_ROLE: ethers.keccak256(ethers.toUtf8Bytes("VAULT_OPERATOR_ROLE")),
    FEED_PROTOCOL_ROLE: ethers.keccak256(ethers.toUtf8Bytes("FEED_PROTOCOL_ROLE")),
    SETTLEMENT_ROLE: ethers.keccak256(ethers.toUtf8Bytes("SETTLEMENT_ROLE")),
    SEAT_OPERATOR_ROLE: ethers.keccak256(ethers.toUtf8Bytes("SEAT_OPERATOR_ROLE")),
    POINTS_OPERATOR_ROLE: ethers.keccak256(ethers.toUtf8Bytes("POINTS_OPERATOR_ROLE")),
};

const ACCESS_CONTROL_ABI = [
    "function hasRole(bytes32 role, address account) view returns (bool)",
    "function getRoleAdmin(bytes32 role) view returns (bytes32)",
];

async function main() {
    const [deployer] = await ethers.getSigners();
    console.log("=== NST 链上角色权限验证 ===");
    console.log(`检查人: ${deployer.address}\n`);

    let passed = 0, failed = 0;

    /**
     * Check if `account` has `role` on `contractName`
     */
    async function checkRole(contractName: string, roleName: string, account: string, expected: boolean) {
        try {
            const contract = new ethers.Contract(
                (ADDRESSES as any)[contractName],
                ACCESS_CONTROL_ABI,
                deployer
            );
            const roleHash = (ROLE_HASHES as any)[roleName];
            const hasIt = await contract.hasRole(roleHash, account);
            const status = hasIt === expected ? "✅" : "❌";
            if (hasIt !== expected) failed++;
            else passed++;
            console.log(`${status} ${contractName}.${roleName} -> ${account.slice(0,10)}... = ${hasIt} (expected ${expected})`);
        } catch (e: any) {
            failed++;
            console.log(`❌ ${contractName}.${roleName} -> ERROR: ${e.message?.slice(0, 80)}`);
        }
    }

    // --- Config: deployer 应该有 DAO_ROLE, OPERATOR_ROLE, GUARDIAN_ROLE ---
    console.log("--- Config 角色 ---");
    await checkRole("Config", "DEFAULT_ADMIN", deployer.address, true);
    await checkRole("Config", "DAO_ROLE", deployer.address, true);
    await checkRole("Config", "OPERATOR_ROLE", deployer.address, true);
    await checkRole("Config", "GUARDIAN_ROLE", deployer.address, true);

    // --- VaultManager: deployer + OptionsCore + OptionsSettlement 应该有 VAULT_OPERATOR_ROLE ---
    console.log("\n--- VaultManager 角色 ---");
    await checkRole("VaultManager", "DEFAULT_ADMIN", deployer.address, true);
    await checkRole("VaultManager", "VAULT_OPERATOR_ROLE", deployer.address, true);
    await checkRole("VaultManager", "VAULT_OPERATOR_ROLE", ADDRESSES.OptionsCore, true);
    await checkRole("VaultManager", "VAULT_OPERATOR_ROLE", ADDRESSES.OptionsSettlement, true);

    // --- OptionsCore: FeedProtocol + OptionsSettlement 应该有对应角色 ---
    console.log("\n--- OptionsCore 角色 ---");
    await checkRole("OptionsCore", "DEFAULT_ADMIN", deployer.address, true);
    await checkRole("OptionsCore", "FEED_PROTOCOL_ROLE", ADDRESSES.FeedProtocol, true);
    await checkRole("OptionsCore", "SETTLEMENT_ROLE", ADDRESSES.OptionsSettlement, true);

    // --- SeatManager ---
    console.log("\n--- SeatManager 角色 ---");
    await checkRole("SeatManager", "DEFAULT_ADMIN", deployer.address, true);
    await checkRole("SeatManager", "SEAT_OPERATOR_ROLE", deployer.address, true);

    // --- PointsManager ---
    console.log("\n--- PointsManager 角色 ---");
    await checkRole("PointsManager", "DEFAULT_ADMIN", deployer.address, true);
    await checkRole("PointsManager", "POINTS_OPERATOR_ROLE", deployer.address, true);

    console.log(`\n=== 结果汇总: ${passed} 通过, ${failed} 失败 ===`);
}

main().catch(console.error);
