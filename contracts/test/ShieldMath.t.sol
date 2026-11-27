// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {LibShield} from "../src/hook/libraries/LibShield.sol";

/// @notice Unit and fuzz tests for the pure fee curve.
contract ShieldMathTest is Test {
    function cfg() internal pure returns (LibShield.Config memory) {
        return LibShield.Config({
            baseFee: 500, maxFee: 100_000, deadbandTicks: 5, captureBps: 9000, halfLifeMs: 20_000, paused: false
        });
    }

    // ------------------------------------------------------------- decay

    function test_decay_exactAtHalvings() public pure {
        assertEq(LibShield.decayFactor(0, 20_000), 1e18);
        assertEq(LibShield.decayFactor(20_000, 20_000), 0.5e18);
        assertEq(LibShield.decayFactor(40_000, 20_000), 0.25e18);
        assertEq(LibShield.decayFactor(10_000, 20_000), 0.75e18); // linear between halvings
        assertEq(LibShield.decayFactor(20_000 * 60, 20_000), 0);
    }

    function testFuzz_decay_monotonic(uint64 a, uint64 b, uint32 halfLife) public pure {
        halfLife = uint32(bound(halfLife, 1, 1 days * 1000));
        (uint64 lo, uint64 hi) = a < b ? (a, b) : (b, a);
        assertGe(LibShield.decayFactor(lo, halfLife), LibShield.decayFactor(hi, halfLife));
        assertLe(LibShield.decayFactor(lo, halfLife), 1e18);
    }

    function testFuzz_decay_withinBoundsOfTrueExponential(uint32 elapsed) public pure {
        uint256 halfLife = 20_000;
        elapsed = uint32(bound(elapsed, 0, 10 * halfLife));
        uint256 d = LibShield.decayFactor(elapsed, halfLife);
        // the piecewise-linear curve sits between the two neighbouring halvings
        uint256 n = elapsed / halfLife;
        assertLe(d, 1e18 >> n);
        assertGe(d, 1e18 >> (n + 1));
    }

    // ---------------------------------------------------------- fee curve

    function test_fee_towardPaysSurge() public pure {
        // reference 200 ticks above the pool, swap pushes price up -> toward
        LibShield.Quote memory q = LibShield.computeFee(cfg(), 80_267, 80_067, true, 0);
        assertTrue(q.toward);
        assertEq(q.gapTicks, 200);
        assertEq(q.fee, 500 + 200 * 100 * 9000 / 10_000); // 18_500 pips = 1.85%
    }

    function test_fee_awayPaysBase() public pure {
        LibShield.Quote memory q = LibShield.computeFee(cfg(), 80_267, 80_067, false, 0);
        assertFalse(q.toward);
        assertEq(q.fee, 500);
    }

    function test_fee_negativeGap() public pure {
        // reference below pool: selling base (price down) is the arbitrage direction
        LibShield.Quote memory q = LibShield.computeFee(cfg(), 79_867, 80_067, false, 0);
        assertTrue(q.toward);
        assertEq(q.fee, 18_500);
        q = LibShield.computeFee(cfg(), 79_867, 80_067, true, 0);
        assertEq(q.fee, 500);
    }

    function test_fee_deadband() public pure {
        LibShield.Quote memory q = LibShield.computeFee(cfg(), 80_072, 80_067, true, 0);
        assertEq(q.fee, 500);
        q = LibShield.computeFee(cfg(), 80_073, 80_067, true, 0);
        assertGt(q.fee, 500);
    }

    function test_fee_cappedAtMax() public pure {
        LibShield.Quote memory q = LibShield.computeFee(cfg(), 90_000, 80_000, true, 0);
        assertEq(q.fee, 100_000);
    }

    function test_fee_paused() public pure {
        LibShield.Config memory c = cfg();
        c.paused = true;
        assertEq(LibShield.computeFee(c, 81_000, 80_000, true, 0).fee, 500);
    }

    function test_fee_decaysWithTime() public pure {
        assertEq(LibShield.computeFee(cfg(), 80_267, 80_067, true, 20_000).fee, 500 + 9000);
        assertEq(LibShield.computeFee(cfg(), 80_267, 80_067, true, 40_000).fee, 500 + 4500);
    }

    function testFuzz_fee_bounded(int24 refTick, int24 poolTick, bool up, uint32 elapsed) public pure {
        refTick = int24(bound(refTick, -887_272, 887_272));
        poolTick = int24(bound(poolTick, -887_272, 887_272));
        LibShield.Quote memory q = LibShield.computeFee(cfg(), refTick, poolTick, up, elapsed);
        assertGe(q.fee, 500);
        assertLe(q.fee, 100_000);
        if (!q.toward) assertEq(q.fee, 500);
    }

    function testFuzz_fee_monotonicInGap(uint16 g1, uint16 g2, uint32 elapsed) public pure {
        (uint16 lo, uint16 hi) = g1 < g2 ? (g1, g2) : (g2, g1);
        uint24 fLo = LibShield.computeFee(cfg(), int24(uint24(lo)), 0, true, elapsed).fee;
        uint24 fHi = LibShield.computeFee(cfg(), int24(uint24(hi)), 0, true, elapsed).fee;
        assertLe(fLo, fHi);
    }

    function testFuzz_fee_monotonicInTime(uint16 gap, uint32 e1, uint32 e2) public pure {
        (uint32 lo, uint32 hi) = e1 < e2 ? (e1, e2) : (e2, e1);
        uint24 fEarly = LibShield.computeFee(cfg(), int24(uint24(gap)), 0, true, lo).fee;
        uint24 fLate = LibShield.computeFee(cfg(), int24(uint24(gap)), 0, true, hi).fee;
        assertGe(fEarly, fLate);
    }

    function testFuzz_fee_symmetric(uint16 gap, uint32 elapsed) public pure {
        int24 g = int24(uint24(gap));
        uint24 up = LibShield.computeFee(cfg(), g, 0, true, elapsed).fee;
        uint24 down = LibShield.computeFee(cfg(), -g, 0, false, elapsed).fee;
        assertEq(up, down);
    }

    // ------------------------------------------------------- orientation

    function testFuzz_orientation(int24 tick, bool zeroForOne, bool baseIsCurrency0) public pure {
        tick = int24(bound(tick, -887_000, 887_000));
        int24 canon = LibShield.canonicalTick(tick, baseIsCurrency0);
        // a zeroForOne swap lowers the pool tick by one; check the canonical direction agrees
        int24 after_ = zeroForOne ? tick - 1 : tick + 1;
        int24 canonAfter = LibShield.canonicalTick(after_, baseIsCurrency0);
        bool up = LibShield.movesCanonicalUp(zeroForOne, baseIsCurrency0);
        assertEq(up, canonAfter > canon);
    }

    function test_validate() public {
        LibShield.Config memory c = cfg();
        c.maxFee = 1_000_001;
        vm.expectRevert(LibShield.InvalidConfig.selector);
        this.validateExt(c);
        c = cfg();
        c.baseFee = 200_000;
        vm.expectRevert(LibShield.InvalidConfig.selector);
        this.validateExt(c);
        c = cfg();
        c.halfLifeMs = 0;
        vm.expectRevert(LibShield.InvalidConfig.selector);
        this.validateExt(c);
        c = cfg();
        c.captureBps = 10_001;
        vm.expectRevert(LibShield.InvalidConfig.selector);
        this.validateExt(c);
    }

    function validateExt(LibShield.Config memory c) external pure {
        LibShield.validate(c);
    }
}
