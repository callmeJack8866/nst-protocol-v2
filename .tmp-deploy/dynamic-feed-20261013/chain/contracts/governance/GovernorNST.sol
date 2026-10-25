// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";

/**
 * @title GovernorNST
 * @notice DAO ?????? ??????????ï¿??????? * @dev ?????????????2.2.1????ï¿?????ï¿?? Timelock ???
 *      MVP ??????????????????????????OZ Governor
 */
contract GovernorNST is Initializable, AccessControlUpgradeable, UUPSUpgradeable {
    // ==================== Custom Errors ====================
    error AlreadyVoted();
    error InvalidVoteType();
    error NotActive();
    error NotAuthorized();
    error ProposalNotActive();
    error VotingEnded();
    error ZeroTimelock();

    // ==================== ?????? ====================
    bytes32 public constant VOTER_ROLE = keccak256("VOTER_ROLE");

    // ==================== ??? ====================
    uint256 public constant VOTING_PERIOD = 3 days;       // ?????????
    uint256 public constant QUORUM_PERCENTAGE = 10;        // ???????????(10%)
    uint256 public constant PROPOSAL_THRESHOLD = 0;        // ????????VP ?????0??
    // ==================== ??ï¿????====================
    address public timelock;
    uint256 public proposalCount;

    enum ProposalState {
        Pending,
        Active,
        Defeated,
        Succeeded,
        Queued,
        Executed,
        Cancelled
    }

    struct Proposal {
        uint256 id;
        address proposer;
        address target;
        uint256 value;
        bytes callData;
        string description;
        uint256 startTime;
        uint256 endTime;
        uint256 forVotes;
        uint256 againstVotes;
        uint256 abstainVotes;
        ProposalState state;
        mapping(address => bool) hasVoted;
    }

    mapping(uint256 => Proposal) public proposals;

    // ==================== ??? ====================
    event ProposalCreated(
        uint256 indexed proposalId,
        address indexed proposer,
        address target,
        string description,
        uint256 startTime,
        uint256 endTime,
        uint256 timestamp
    );

    event VoteCast(
        uint256 indexed proposalId,
        address indexed voter,
        uint8 support,       // 0=against, 1=for, 2=abstain
        uint256 timestamp
    );

    event ProposalExecuted(uint256 indexed proposalId, uint256 timestamp);
    event ProposalCancelled(uint256 indexed proposalId, uint256 timestamp);
    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /**
     * @notice Initialize the governance proxy
     * @param _timelock Timelock controller address
     * @param _admin Initial admin
     */
    function initialize(address _timelock, address _admin) public initializer {
        __AccessControl_init();
        __UUPSUpgradeable_init();

        if (_timelock == address(0)) revert ZeroTimelock();

        timelock = _timelock;

        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
        _grantRole(VOTER_ROLE, _admin);
    }

    function _authorizeUpgrade(address) internal override onlyRole(DEFAULT_ADMIN_ROLE) {}

    // ==================== ?????? ====================

    /**
     * @notice ??????
     * @param _target ??????
     * @param _value ETH ???
     * @param _callData ??????
     * @param _description ??????
     */
    function propose(
        address _target,
        uint256 _value,
        bytes calldata _callData,
        string calldata _description
    ) external onlyRole(VOTER_ROLE) returns (uint256 proposalId) {
        proposalId = ++proposalCount;

        Proposal storage p = proposals[proposalId];
        p.id = proposalId;
        p.proposer = msg.sender;
        p.target = _target;
        p.value = _value;
        p.callData = _callData;
        p.description = _description;
        p.startTime = block.timestamp;
        p.endTime = block.timestamp + VOTING_PERIOD;
        p.state = ProposalState.Active;

        emit ProposalCreated(proposalId, msg.sender, _target, _description, p.startTime, p.endTime, block.timestamp);
    }

    /**
     * @notice ???
     * @param proposalId ??? ID
     * @param support ?????? (0=???, 1=???, 2=???)
     */
    function castVote(uint256 proposalId, uint8 support) external onlyRole(VOTER_ROLE) {
        Proposal storage p = proposals[proposalId];
        if (p.state != ProposalState.Active) revert ProposalNotActive();
        if (block.timestamp > p.endTime) revert VotingEnded();
        if (p.hasVoted[msg.sender]) revert AlreadyVoted();
        if (support > 2) revert InvalidVoteType();

        p.hasVoted[msg.sender] = true;

        if (support == 0) {
            p.againstVotes += 1;
        } else if (support == 1) {
            p.forVotes += 1;
        } else {
            p.abstainVotes += 1;
        }

        emit VoteCast(proposalId, msg.sender, support, block.timestamp);
    }

    /**
     * @notice ??????????????? admin??     */
    function cancel(uint256 proposalId) external {
        Proposal storage p = proposals[proposalId];
        if (msg.sender != p.proposer || hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAuthorized();
        if (p.state != ProposalState.Active) revert NotActive();

        p.state = ProposalState.Cancelled;

        emit ProposalCancelled(proposalId, block.timestamp);
    }

    // ==================== ??? ====================

    /**
     * @notice ????????ï¿?     */
    function getProposalState(uint256 proposalId) external view returns (ProposalState) {
        Proposal storage p = proposals[proposalId];
        if (p.state == ProposalState.Cancelled) return ProposalState.Cancelled;
        if (p.state == ProposalState.Executed) return ProposalState.Executed;
        if (block.timestamp <= p.endTime) return ProposalState.Active;
        if (p.forVotes > p.againstVotes) return ProposalState.Succeeded;
        return ProposalState.Defeated;
    }

    /**
     * @notice ????????????
     */
    function getProposalVotes(uint256 proposalId) external view returns (
        uint256 forVotes,
        uint256 againstVotes,
        uint256 abstainVotes
    ) {
        Proposal storage p = proposals[proposalId];
        return (p.forVotes, p.againstVotes, p.abstainVotes);
    }
}
