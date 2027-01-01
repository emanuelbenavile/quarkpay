//! No signature is ever mocked for `claim`: the payout has to work with nobody's.
//!
//! Set `CHANNEL_WASM` and `PAYOUT_WASM` to run these tests on the compiled files.

extern crate std;

use super::*;
use channel::{ChannelContract, ChannelContractClient, Terms as ChannelTerms};
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::StellarAssetClient,
    ConstructorArgs,
};

const PRICE: i128 = 100_000; // 0.01 USDC, 7 decimals
const FUNDS: i128 = 10_000_000;
const START: u64 = 1_800_000_000;
const FEE_BPS: u32 = 200;

struct World {
    env: Env,
    channel: Address,
    payout: Address,
    token: Address,
    buyer: Address,
    owner: Address,
    fee_to: Address,
    session: SigningKey,
}

fn register<C, A>(env: &Env, file: &str, code: C, args: A) -> Address
where
    C: soroban_sdk::testutils::Register,
    A: ConstructorArgs,
{
    match std::env::var(file) {
        Ok(path) => {
            let wasm = std::fs::read(path).expect("the compiled file is not readable");
            env.register(wasm.as_slice(), args)
        }
        Err(_) => env.register(code, args),
    }
}

/// `keys[0]` is the anchor and `keys[i]` opens block `i`.
fn chain(env: &Env, blocks: u32) -> std::vec::Vec<BytesN<32>> {
    let mut keys = std::vec![BytesN::from_array(env, &[1; 32])];
    for _ in 0..blocks {
        let next = env.crypto().sha256(&keys.last().unwrap().clone().into());
        keys.push(next.to_bytes());
    }
    keys.reverse();
    keys
}

impl World {
    fn new(fee_bps: u32) -> Self {
        let env = Env::default();
        env.ledger().set_timestamp(START);
        let channel = register(&env, "CHANNEL_WASM", ChannelContract, ());
        let token = env
            .register_stellar_asset_contract_v2(Address::generate(&env))
            .address();
        let (buyer, owner, fee_to) = (
            Address::generate(&env),
            Address::generate(&env),
            Address::generate(&env),
        );
        let terms = Terms {
            owner: owner.clone(),
            channel: channel.clone(),
            token: token.clone(),
            fee_to: fee_to.clone(),
            fee_bps,
        };
        let payout = register(&env, "PAYOUT_WASM", PayoutContract, (terms,));
        env.mock_all_auths();
        StellarAssetClient::new(&env, &token).mint(&buyer, &FUNDS);
        env.set_auths(&[]);
        World {
            env,
            channel,
            payout,
            token,
            buyer,
            owner,
            fee_to,
            session: SigningKey::from_bytes(&[7; 32]),
        }
    }

    fn open(&self, anchor: &BytesN<32>, price: i128, max_blocks: u32) -> BytesN<32> {
        self.env.mock_all_auths();
        let id = ChannelContractClient::new(&self.env, &self.channel).open(&ChannelTerms {
            buyer: self.buyer.clone(),
            provider: self.payout.clone(),
            token: self.token.clone(),
            session_key: BytesN::from_array(&self.env, self.session.verifying_key().as_bytes()),
            anchor: anchor.clone(),
            price_per_block: price,
            max_blocks,
            deadline: START + 600,
        });
        self.env.set_auths(&[]);
        id
    }

    fn voucher(&self, id: &BytesN<32>, blocks: u32) -> BytesN<64> {
        let message =
            ChannelContractClient::new(&self.env, &self.channel).voucher_message(id, &blocks);
        let bytes: std::vec::Vec<u8> = message.iter().collect();
        BytesN::from_array(&self.env, &self.session.sign(&bytes).to_bytes())
    }

    fn client(&self) -> PayoutContractClient<'_> {
        PayoutContractClient::new(&self.env, &self.payout)
    }

    fn balance(&self, who: &Address) -> i128 {
        TokenClient::new(&self.env, &self.token).balance(who)
    }

    /// Owner, QuarkPay and the payout contract.
    fn balances(&self) -> (i128, i128, i128) {
        (
            self.balance(&self.owner),
            self.balance(&self.fee_to),
            self.balance(&self.payout),
        )
    }
}

#[test]
fn the_owner_gets_the_money_and_the_contract_keeps_none() {
    let w = World::new(FEE_BPS);
    let keys = chain(&w.env, 5);
    let id = w.open(&keys[0], PRICE, 5);

    assert_eq!(w.client().claim(&id, &2, &w.voucher(&id, 2), &keys[2]), 196_000);
    assert_eq!(w.balances(), (196_000, 4_000, 0));

    w.client().claim(&id, &5, &w.voucher(&id, 5), &keys[5]);
    assert_eq!(w.balances(), (490_000, 10_000, 0));
}

#[test]
fn with_no_fee_the_owner_gets_everything() {
    let w = World::new(0);
    let keys = chain(&w.env, 1);
    let id = w.open(&keys[0], PRICE, 1);
    w.client().claim(&id, &1, &w.voucher(&id, 1), &keys[1]);
    assert_eq!(w.balances(), (PRICE, 0, 0));
}

#[test]
fn rounding_favors_the_owner() {
    let w = World::new(FEE_BPS);
    let keys = chain(&w.env, 1);
    let id = w.open(&keys[0], 49, 1);
    w.client().claim(&id, &1, &w.voucher(&id, 1), &keys[1]);
    assert_eq!(w.balances(), (49, 0, 0));
}

#[test]
fn nobody_collects_without_the_voucher_or_the_key() {
    let w = World::new(FEE_BPS);
    let keys = chain(&w.env, 3);
    let id = w.open(&keys[0], PRICE, 3);

    let one = w.voucher(&id, 1);
    assert!(w.client().try_claim(&id, &2, &one, &keys[2]).is_err());
    assert!(w.client().try_claim(&id, &1, &one, &keys[2]).is_err());
    assert_eq!(w.balances(), (0, 0, 0));

    w.client().claim(&id, &1, &one, &keys[1]);
    assert!(w.client().try_claim(&id, &1, &one, &keys[1]).is_err());
    assert_eq!(w.balances(), (98_000, 2_000, 0));
}

#[test]
fn nobody_can_claim_around_the_payout() {
    let w = World::new(FEE_BPS);
    let keys = chain(&w.env, 1);
    let id = w.open(&keys[0], PRICE, 1);
    let channel = ChannelContractClient::new(&w.env, &w.channel);
    assert!(channel
        .try_claim(&id, &1, &w.voucher(&id, 1), &keys[1])
        .is_err());
}

#[test]
fn a_late_claim_pays_nobody_and_the_buyer_recovers() {
    let w = World::new(FEE_BPS);
    let keys = chain(&w.env, 1);
    let id = w.open(&keys[0], PRICE, 1);
    let voucher = w.voucher(&id, 1);
    w.env.ledger().set_timestamp(START + 600);
    assert!(w.client().try_claim(&id, &1, &voucher, &keys[1]).is_err());
    w.env.mock_all_auths();
    ChannelContractClient::new(&w.env, &w.channel).recover(&id);
    assert_eq!(w.balance(&w.buyer), FUNDS);
    assert_eq!(w.balances(), (0, 0, 0));
}

#[test]
#[should_panic(expected = "#101")]
fn a_fee_over_the_limit_is_refused() {
    World::new(MAX_FEE_BPS + 1);
}
