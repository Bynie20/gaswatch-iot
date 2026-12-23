// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title GaswatchData
 * @notice Append-only audit ledger for GASWATCH IoT gas/smoke/flame telemetry hashes.
 * @dev Interface matches course guide:
 *      storeData(string,string), getCount(), getRecord(uint256).
 *      NEVER store raw personal data (PII) on-chain.
 */
contract GaswatchData {
    struct Record {
        string deviceId;
        string dataHash;
        uint256 timestamp;
    }

    Record[] private records;

    event DataStored(
        uint256 indexed index,
        string deviceId,
        string dataHash,
        uint256 timestamp
    );

    function storeData(string memory deviceId, string memory dataHash) public {
        uint256 index = records.length;
        records.push(Record(deviceId, dataHash, block.timestamp));
        emit DataStored(index, deviceId, dataHash, block.timestamp);
    }

    function getCount() public view returns (uint256) {
        return records.length;
    }

    function getRecord(uint256 index)
        public
        view
        returns (string memory, string memory, uint256)
    {
        require(index < records.length, "Record index out of bounds");
        Record memory r = records[index];
        return (r.deviceId, r.dataHash, r.timestamp);
    }
}
