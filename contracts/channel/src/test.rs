//! No test here uses `mock_all_auths`: it approves every signature and would
//! hide a missing `require_auth`. Each call approves one exact invocation.
//!
//! Set `CHANNEL_WASM=<path>` to run the same tests against the compiled file.

extern crate std;

use super::*;
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    testutils::{
        storage::Persistent as _, Address as _, EnvTestConfig, Events as _, Ledger as _, MockAuth,
        MockAuthInvoke,
    },
    token::StellarAssetClient,
    Event as _, IntoVal, Val, Vec,
};

const PRICE: i128 = 100_000; // 0.01 USDC, 7 decimals
const FUNDS: i128 = 10_000_000;
const START: u64 = 1_800_000_000;

struct World {
    env: Env,
    id: Address,
    token: Address,
    buyer: Address,
    provider: Address,
    session: SigningKey,
}

/// `keys[0]` is the anchor and `keys[i]` opens block `i`.
fn chain(env: &Env, seed: u8, blocks: u32) -> std::vec::Vec<BytesN<32>> {
    let mut keys = std::vec![BytesN::from_array(env, &[seed; 32])];
    for _ in 0..blocks {
        let next = env.crypto().sha256(&keys.last().unwrap().clone().into());
        keys.push(next.to_bytes());
    }
    keys.reverse();
    keys
}

impl World {
    fn new() -> Self {
        let env = Env::new_with_config(EnvTestConfig {
            capture_snapshot_at_drop: false,
        });
        env.ledger().set_timestamp(START);
        let id = match std::env::var("CHANNEL_WASM") {
            Ok(path) => {
                let wasm = std::fs::read(path).expect("CHANNEL_WASM is not readable");
                env.register(wasm.as_slice(), ())
            }
            Err(_) => env.register(ChannelContract, ()),
        };
        let issuer = Address::generate(&env);
        let token = env
            .register_stellar_asset_contract_v2(issuer.clone())
            .address();
        let w = World {
            id,
            token,
            buyer: Address::generate(&env),
            provider: Address::generate(&env),
            session: SigningKey::from_bytes(&[7; 32]),
            env,
        };
        let args = (&w.buyer, FUNDS).into_val(&w.env);
        w.allow(&issuer, &w.token, "mint", args, &[]);
        StellarAssetClient::new(&w.env, &w.token).mint(&w.buyer, &FUNDS);
        w.nobody_signs();
        w
    }

    fn client(&self) -> ChannelContractClient<'_> {
        ChannelContractClient::new(&self.env, &self.id)
    }

    fn balance(&self, who: &Address) -> i128 {
        TokenClient::new(&self.env, &self.token).balance(who)
    }

    /// Buyer, provider and contract balances.
    fn balances(&self) -> (i128, i128, i128) {
        (
            self.balance(&self.buyer),
            self.balance(&self.provider),
            self.balance(&self.id),
        )
    }

    fn nobody_signs(&self) {
        self.env.set_auths(&[]);
    }

    fn allow(&self, who: &Address, on: &Address, f: &str, args: Vec<Val>, sub: &[MockAuthInvoke]) {
        self.env.mock_auths(&[MockAuth {
            address: who,
            invoke: &MockAuthInvoke {
                contract: on,
                fn_name: f,
                args,
                sub_invokes: sub,
            },
        }]);
    }

    fn terms(&self, anchor: &BytesN<32>, max_blocks: u32) -> Terms {
        Terms {
            buyer: self.buyer.clone(),
            provider: self.provider.clone(),
            token: self.token.clone(),
            session_key: BytesN::from_array(&self.env, self.session.verifying_key().as_bytes()),
            anchor: anchor.clone(),
            price_per_block: PRICE,
            max_blocks,
            deadline: START + 600,
        }
    }

    fn sign_open(&self, who: &Address, terms: &Terms) {
        let deposit = terms
            .price_per_block
            .saturating_mul(terms.max_blocks.into());
        let transfer = MockAuthInvoke {
            contract: &terms.token,
            fn_name: "transfer",
            args: (&terms.buyer, &self.id, deposit).into_val(&self.env),
            sub_invokes: &[],
        };
        let args = (terms,).into_val(&self.env);
        self.allow(who, &self.id, "open", args, &[transfer]);
    }

    fn open(&self, terms: &Terms) -> BytesN<32> {
        self.sign_open(&terms.buyer, terms);
        let id = self.client().open(terms);
        self.nobody_signs();
        id
    }

    fn voucher(&self, id: &BytesN<32>, blocks: u32) -> BytesN<64> {
        self.sign(&self.session, self.client().voucher_message(id, &blocks))
    }

    fn sign(&self, by: &SigningKey, message: Bytes) -> BytesN<64> {
        let bytes: std::vec::Vec<u8> = message.iter().collect();
        BytesN::from_array(&self.env, &by.sign(&bytes).to_bytes())
    }

    /// Claims with only `who` signing. `None` means the call was rejected
    /// without a typed error, as a bad signature or missing approval is.
    fn claim_as(
        &self,
        who: &Address,
        id: &BytesN<32>,
        blocks: u32,
        voucher: &BytesN<64>,
        key: &BytesN<32>,
    ) -> Result<i128, Option<Error>> {
        let args = (id, blocks, voucher, key).into_val(&self.env);
        self.allow(who, &self.id, "claim", args, &[]);
        let result = self.client().try_claim(id, &blocks, voucher, key);
        match result {
            Ok(paid) => Ok(paid.unwrap()),
            Err(e) => Err(e.ok()),
        }
    }

    fn claim(&self, id: &BytesN<32>, blocks: u32, key: &BytesN<32>) -> Result<i128, Option<Error>> {
        let voucher = self.voucher(id, blocks);
        self.claim_as(&self.provider, id, blocks, &voucher, key)
    }

    fn recover_as(&self, who: &Address, id: &BytesN<32>) -> Result<i128, Option<Error>> {
        self.allow(who, &self.id, "recover", (id,).into_val(&self.env), &[]);
        match self.client().try_recover(id) {
            Ok(amount) => Ok(amount.unwrap()),
            Err(e) => Err(e.ok()),
        }
    }
}

#[test]
fn pays_block_by_block_and_returns_the_rest() {
    let w = World::new();
    let keys = chain(&w.env, 1, 3);
    let id = w.open(&w.terms(&keys[0], 3));
    assert_eq!(w.balances(), (FUNDS - 3 * PRICE, 0, 3 * PRICE));

    assert_eq!(w.claim(&id, 1, &keys[1]), Ok(PRICE));
    assert_eq!(w.claim(&id, 2, &keys[2]), Ok(PRICE));
    assert_eq!(w.balances(), (FUNDS - 3 * PRICE, 2 * PRICE, PRICE));
    let channel = w.client().get(&id);
    assert_eq!((channel.claimed_blocks, &channel.last_key), (2, &keys[2]));

    w.env.ledger().set_timestamp(START + 600);
    assert_eq!(w.recover_as(&w.buyer, &id), Ok(PRICE));
    assert_eq!(w.balances(), (FUNDS - 2 * PRICE, 2 * PRICE, 0));
}

#[test]
fn if_the_ai_never_answers_the_buyer_gets_everything_back() {
    let w = World::new();
    let id = w.open(&w.terms(&chain(&w.env, 1, 3)[0], 3));
    w.env.ledger().set_timestamp(START + 600);
    assert_eq!(w.recover_as(&w.buyer, &id), Ok(3 * PRICE));
    assert_eq!(w.balances(), (FUNDS, 0, 0));
    assert_eq!(
        w.recover_as(&w.buyer, &id),
        Err(Some(Error::ChannelNotFound))
    );
}

#[test]
fn one_claim_can_cover_several_blocks() {
    let w = World::new();
    let keys = chain(&w.env, 1, 5);
    let id = w.open(&w.terms(&keys[0], 5));
    assert_eq!(w.claim(&id, 4, &keys[4]), Ok(4 * PRICE));
    assert_eq!(w.claim(&id, 5, &keys[5]), Ok(PRICE));
    assert_eq!(w.balances(), (FUNDS - 5 * PRICE, 5 * PRICE, 0));
    w.env.ledger().set_timestamp(START + 600);
    assert_eq!(w.recover_as(&w.buyer, &id), Ok(0));
}

#[test]
fn each_payment_publishes_the_key_that_opens_the_block() {
    let w = World::new();
    let keys = chain(&w.env, 1, 3);
    let id = w.open(&w.terms(&keys[0], 3));
    w.claim(&id, 2, &keys[2]).unwrap();
    let expected = KeyRevealed {
        id: id.clone(),
        blocks: 2,
        key: keys[2].clone(),
        paid: 2 * PRICE,
    };
    let events = w.env.events().all().filter_by_contract(&w.id);
    assert_eq!(events, std::vec![expected.to_xdr(&w.env, &w.id)]);
}

#[test]
fn no_payment_without_the_right_key() {
    let w = World::new();
    let keys = chain(&w.env, 1, 3);
    let id = w.open(&w.terms(&keys[0], 3));
    let before = w.balances();
    let junk = BytesN::from_array(&w.env, &[9; 32]);
    // Unrelated key, the public anchor, and real keys of the wrong block.
    for key in [&junk, &keys[0], &keys[2], &keys[3]] {
        assert_eq!(w.claim(&id, 1, key), Err(Some(Error::WrongKey)));
    }
    assert_eq!(w.balances(), before);
    assert_eq!(w.client().get(&id).claimed_blocks, 0);
}

#[test]
fn a_voucher_only_works_for_its_own_channel_and_count() {
    let w = World::new();
    let keys = chain(&w.env, 1, 3);
    let id = w.open(&w.terms(&keys[0], 3));
    // Same session key and same block keys, so only the id tells them apart.
    let mut terms = w.terms(&keys[0], 3);
    terms.deadline += 1;
    let other = w.open(&terms);
    let before = w.balances();

    // Signed for another channel.
    let v = w.voucher(&other, 1);
    assert_eq!(w.claim_as(&w.provider, &id, 1, &v, &keys[1]), Err(None));
    // Signed for one block, used for three.
    let v = w.voucher(&id, 1);
    assert_eq!(w.claim_as(&w.provider, &id, 3, &v, &keys[3]), Err(None));
    // Signed by someone else.
    let thief = SigningKey::from_bytes(&[8; 32]);
    let v = w.sign(&thief, w.client().voucher_message(&id, &1));
    assert_eq!(w.claim_as(&w.provider, &id, 1, &v, &keys[1]), Err(None));

    assert_eq!(w.balances(), before);
}

#[test]
fn voucher_bytes_name_the_network_the_contract_and_the_channel() {
    let w = World::new();
    let id = BytesN::from_array(&w.env, &[5; 32]);
    let mut expected = std::vec::Vec::from(VOUCHER_TAG);
    expected.extend(w.env.ledger().network_id().to_array());
    expected.extend(w.id.clone().to_xdr(&w.env).iter());
    expected.extend(id.to_array());
    expected.extend(2u32.to_be_bytes());
    let message: std::vec::Vec<u8> = w.client().voucher_message(&id, &2).iter().collect();
    assert_eq!(message, expected);
}

#[test]
fn the_same_block_is_never_paid_twice() {
    let w = World::new();
    let keys = chain(&w.env, 1, 3);
    let id = w.open(&w.terms(&keys[0], 3));
    w.claim(&id, 2, &keys[2]).unwrap();
    let before = w.balances();
    assert_eq!(w.claim(&id, 2, &keys[2]), Err(Some(Error::NothingToClaim)));
    assert_eq!(w.claim(&id, 1, &keys[1]), Err(Some(Error::NothingToClaim)));
    assert_eq!(w.balances(), before);
}

#[test]
fn never_pays_above_the_cap_even_with_a_valid_voucher_and_key() {
    let w = World::new();
    // The provider's chain is longer than the cap, and another buyer's
    // deposit is in the contract, so only the cap check protects it.
    let keys = chain(&w.env, 1, 4);
    let id = w.open(&w.terms(&keys[0], 3));
    w.open(&w.terms(&chain(&w.env, 2, 3)[0], 3));
    assert_eq!(w.claim(&id, 4, &keys[4]), Err(Some(Error::OverCap)));
    assert_eq!(w.claim(&id, 3, &keys[3]), Ok(3 * PRICE));
    assert_eq!(w.balance(&w.id), 3 * PRICE);
}

#[test]
fn claims_stop_and_recovery_starts_at_the_same_second() {
    let w = World::new();
    let keys = chain(&w.env, 1, 3);
    let id = w.open(&w.terms(&keys[0], 3));

    w.env.ledger().set_timestamp(START + 599);
    assert_eq!(w.recover_as(&w.buyer, &id), Err(Some(Error::NotExpired)));
    assert_eq!(w.claim(&id, 1, &keys[1]), Ok(PRICE));

    w.env.ledger().set_timestamp(START + 600);
    assert_eq!(w.claim(&id, 2, &keys[2]), Err(Some(Error::Expired)));
    assert_eq!(w.recover_as(&w.buyer, &id), Ok(2 * PRICE));
}

#[test]
fn every_action_needs_its_own_signer() {
    let w = World::new();
    let keys = chain(&w.env, 1, 3);
    let terms = w.terms(&keys[0], 3);

    w.sign_open(&w.provider, &terms);
    assert!(w.client().try_open(&terms).is_err());
    assert_eq!(w.balances(), (FUNDS, 0, 0));

    let id = w.open(&terms);
    let v = w.voucher(&id, 1);
    assert_eq!(w.claim_as(&w.buyer, &id, 1, &v, &keys[1]), Err(None));
    w.nobody_signs();
    assert!(w.client().try_claim(&id, &1, &v, &keys[1]).is_err());

    w.env.ledger().set_timestamp(START + 600);
    assert_eq!(w.recover_as(&w.provider, &id), Err(None));
    w.nobody_signs();
    assert!(w.client().try_recover(&id).is_err());
    assert_eq!(w.balances(), (FUNDS - 3 * PRICE, 0, 3 * PRICE));
}

#[test]
fn the_buyer_must_sign_these_exact_terms() {
    let w = World::new();
    let signed = w.terms(&chain(&w.env, 1, 3)[0], 3);
    let mut altered = signed.clone();
    altered.provider = Address::generate(&w.env);
    // The buyer approved the first terms and the deposit, not the second terms.
    w.sign_open(&w.buyer, &signed);
    assert!(w.client().try_open(&altered).is_err());
    assert_eq!(w.balances(), (FUNDS, 0, 0));
}

#[test]
fn rejects_terms_that_make_no_sense() {
    let w = World::new();
    let good = w.terms(&chain(&w.env, 1, 3)[0], 3);
    type Change = fn(&mut Terms);
    let cases: [(Change, Error); 8] = [
        (|t| t.price_per_block = 0, Error::InvalidPrice),
        (|t| t.price_per_block = -1, Error::InvalidPrice),
        (|t| t.max_blocks = 0, Error::InvalidBlocks),
        (|t| t.max_blocks = MAX_BLOCKS + 1, Error::InvalidBlocks),
        (|t| t.deadline = START, Error::InvalidDeadline),
        (|t| t.deadline = START - 1, Error::InvalidDeadline),
        (
            |t| t.deadline = START + MAX_DURATION + 1,
            Error::InvalidDeadline,
        ),
        (|t| t.price_per_block = i128::MAX, Error::DepositOverflow),
    ];
    for (change, error) in cases {
        let mut terms = good.clone();
        change(&mut terms);
        w.sign_open(&w.buyer, &terms);
        assert_eq!(w.client().try_open(&terms), Err(Ok(error)));
    }
    assert_eq!(w.balances(), (FUNDS, 0, 0));
}

#[test]
fn the_id_is_the_hash_of_every_term() {
    let w = World::new();
    let good = w.terms(&chain(&w.env, 1, 3)[0], 3);
    type Change = fn(&mut Terms);
    let changes: [Change; 5] = [
        |_| {},
        |t| t.anchor = BytesN::from_array(&t.anchor.env().clone(), &[9; 32]),
        |t| t.price_per_block += 1,
        |t| t.max_blocks += 1,
        |t| t.deadline += 1,
    ];
    let mut ids = std::vec::Vec::new();
    for change in changes {
        let mut terms = good.clone();
        change(&mut terms);
        let id = w.open(&terms);
        let hash = w.env.crypto().sha256(&terms.to_xdr(&w.env)).to_bytes();
        assert_eq!(id, hash);
        assert!(!ids.contains(&id));
        ids.push(id);
    }
}

#[test]
fn the_same_terms_never_open_twice() {
    let w = World::new();
    let keys = chain(&w.env, 1, 3);
    let terms = w.terms(&keys[0], 3);
    let id = w.open(&terms);
    w.claim(&id, 1, &keys[1]).unwrap();
    let before = (w.balances(), w.client().get(&id));

    let open_again = || {
        w.sign_open(&w.buyer, &terms);
        w.client().try_open(&terms)
    };
    assert_eq!(open_again(), Err(Ok(Error::ChannelExists)));
    assert_eq!((w.balances(), w.client().get(&id)), before);

    // Once recovered the channel is gone, but its deadline has passed.
    w.env.ledger().set_timestamp(START + 600);
    w.recover_as(&w.buyer, &id).unwrap();
    assert_eq!(open_again(), Err(Ok(Error::InvalidDeadline)));
}

#[test]
fn two_channels_do_not_share_prices_keys_or_money() {
    let w = World::new();
    let (a, b) = (chain(&w.env, 1, 3), chain(&w.env, 2, 2));
    let id_a = w.open(&w.terms(&a[0], 3));
    let mut terms = w.terms(&b[0], 2);
    terms.price_per_block = 7 * PRICE;
    let id_b = w.open(&terms);
    assert_ne!(id_a, id_b);

    assert_eq!(w.claim(&id_a, 1, &b[1]), Err(Some(Error::WrongKey)));
    assert_eq!(w.claim(&id_b, 1, &a[1]), Err(Some(Error::WrongKey)));
    assert_eq!(w.claim(&id_a, 1, &a[1]), Ok(PRICE));
    assert_eq!(w.claim(&id_b, 1, &b[1]), Ok(7 * PRICE));
    assert_eq!(w.balance(&w.id), 2 * PRICE + 7 * PRICE);
}

#[test]
fn storage_outlives_the_deadline() {
    let w = World::new();
    let mut terms = w.terms(&chain(&w.env, 1, 3)[0], 3);
    terms.deadline = START + MAX_DURATION;
    let id = w.open(&terms);
    let ttl = w.env.as_contract(&w.id, || {
        w.env.storage().persistent().get_ttl(&DataKey::Channel(id))
    });
    assert!(ttl as u64 * SECONDS_PER_LEDGER > MAX_DURATION);
}

/// Random valid and invalid actions on three channels. After each one, the
/// contract must hold exactly what its open channels still owe.
#[test]
fn the_contract_always_holds_what_it_owes() {
    let w = World::new();
    let mut seed = 0x9E37_79B9_7F4A_7C15u64;
    let mut roll = |n: u64| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed % n
    };
    let mut channels = std::vec::Vec::new();
    for i in 0..3u8 {
        let keys = chain(&w.env, i + 1, 8);
        let mut terms = w.terms(&keys[0], 6);
        terms.price_per_block = PRICE * (i as i128 + 1);
        terms.deadline = START + 200 * (i as u64 + 1);
        channels.push((w.open(&terms), keys, terms, 0u32, true));
    }
    let (mut accepted, mut rejected) = (0, 0);
    for step in 0..120u64 {
        w.env.ledger().set_timestamp(START + step * 6);
        let (id, keys, terms, claimed, live) = &mut channels[roll(3) as usize];
        let open = w.env.ledger().timestamp() < terms.deadline;
        let ok = if roll(3) == 0 {
            let ok = w.recover_as(&w.buyer, id).is_ok();
            assert_eq!(ok, *live && !open);
            *live &= !ok;
            ok
        } else {
            // Half the time the block and its key match and move forward.
            let (blocks, key) = if roll(2) == 0 {
                let next = *claimed + 1 + roll(2) as u32;
                (next, next as usize)
            } else {
                (roll(8) as u32, roll(8) as usize)
            };
            let ok = w.claim(id, blocks, &keys[key]).is_ok();
            let valid = blocks as usize == key && blocks > *claimed && blocks <= 6;
            assert_eq!(ok, *live && open && valid);
            if ok {
                *claimed = blocks;
            }
            ok
        };
        if ok {
            accepted += 1
        } else {
            rejected += 1
        }
        let owed: i128 = channels
            .iter()
            .filter(|c| c.4)
            .map(|(_, _, t, claimed, _)| t.price_per_block * (t.max_blocks - claimed) as i128)
            .sum();
        assert_eq!(w.balance(&w.id), owed);
        let (buyer, provider, contract) = w.balances();
        assert_eq!(buyer + provider + contract, FUNDS);
    }
    assert!(accepted > 10 && rejected > 10, "{accepted} / {rejected}");
}

/// The worst claim hashes `MAX_BLOCKS` times. Only meaningful on the compiled file.
#[test]
fn the_longest_claim_fits_in_one_transaction() {
    let w = World::new();
    let keys = chain(&w.env, 1, MAX_BLOCKS);
    let mut terms = w.terms(&keys[0], MAX_BLOCKS);
    terms.price_per_block = 1;
    let id = w.open(&terms);
    assert_eq!(
        w.claim(&id, MAX_BLOCKS, &keys[MAX_BLOCKS as usize]),
        Ok(MAX_BLOCKS as i128)
    );
    let cpu = w.env.cost_estimate().resources().instructions;
    std::println!("longest claim: {cpu} CPU instructions");
    assert!(cpu < 100_000_000);
}
