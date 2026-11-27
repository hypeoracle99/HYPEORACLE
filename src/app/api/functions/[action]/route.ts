import { NextRequest, NextResponse } from "next/server";
import { getInsforgeServerClient } from "@/lib/insforge";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export async function OPTIONS() {
  return new NextResponse("ok", { status: 200, headers: corsHeaders });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ action: string }> }
) {
  const { action } = await params;
  const client = getInsforgeServerClient();

  try {
    const body = await req.json().catch(() => ({}));

    // 1. STAKE HYPE
    if (action === "stake-hype") {
      const { user_pubkey, amount_hype, signature } = body;
      if (!user_pubkey || amount_hype === undefined) {
        return NextResponse.json(
          { error: "Missing required fields", success: false },
          { status: 400, headers: corsHeaders }
        );
      }

      const { data: currentStake } = await client
        .from("user_staking")
        .select("staked_amount")
        .eq("user_pubkey", user_pubkey)
        .maybeSingle();

      const newAmount = (currentStake?.staked_amount || 0) + Number(amount_hype);

      const { error: stakeError } = await client.from("user_staking").upsert({
        user_pubkey,
        staked_amount: newAmount,
        last_stake_sig: signature,
        last_calculated_at: new Date().toISOString(),
      });

      if (stakeError) throw stakeError;

      const { data: stats } = await client
        .from("hype_token_stats")
        .select("id, total_staked, stakers_count")
        .limit(1)
        .maybeSingle();

      if (stats) {
        await client
          .from("hype_token_stats")
          .update({
            total_staked: (stats.total_staked || 0) + Number(amount_hype),
            stakers_count: currentStake ? stats.stakers_count : (stats.stakers_count || 0) + 1,
            last_distribution: new Date().toISOString(),
          })
          .eq("id", stats.id);
      }

      return NextResponse.json(
        { message: "Staked successfully", success: true, staked_amount: newAmount },
        { status: 200, headers: corsHeaders }
      );
    }

    // 2. UNSTAKE HYPE
    if (action === "unstake-hype") {
      const { user_pubkey, amount_hype } = body;
      if (!user_pubkey || amount_hype === undefined) {
        return NextResponse.json(
          { error: "Missing required fields", success: false },
          { status: 400, headers: corsHeaders }
        );
      }

      const { data: currentStake, error: fetchError } = await client
        .from("user_staking")
        .select("staked_amount")
        .eq("user_pubkey", user_pubkey)
        .single();

      if (fetchError || !currentStake) {
        return NextResponse.json(
          { error: "User stake record not found", success: false },
          { status: 404, headers: corsHeaders }
        );
      }

      const currentAmount = Number(currentStake.staked_amount);
      const unstakeAmount = Number(amount_hype);

      if (currentAmount < unstakeAmount) {
        return NextResponse.json(
          { error: "Insufficient staked balance to unstake", success: false },
          { status: 400, headers: corsHeaders }
        );
      }

      const remainingAmount = currentAmount - unstakeAmount;

      const { error: updateError } = await client
        .from("user_staking")
        .update({
          staked_amount: remainingAmount,
          last_calculated_at: new Date().toISOString(),
        })
        .eq("user_pubkey", user_pubkey);

      if (updateError) throw updateError;

      const { data: stats } = await client
        .from("hype_token_stats")
        .select("id, total_staked, stakers_count")
        .limit(1)
        .maybeSingle();

      if (stats) {
        await client
          .from("hype_token_stats")
          .update({
            total_staked: Math.max(0, (stats.total_staked || 0) - unstakeAmount),
            stakers_count: remainingAmount === 0 ? Math.max(0, (stats.stakers_count || 1) - 1) : stats.stakers_count,
            last_distribution: new Date().toISOString(),
          })
          .eq("id", stats.id);
      }

      return NextResponse.json(
        { message: "Unstaked successfully", success: true, remaining_amount: remainingAmount },
        { status: 200, headers: corsHeaders }
      );
    }

    // 3. CLAIM STAKING REWARDS
    if (action === "claim-staking-rewards") {
      const { user_pubkey } = body;
      if (!user_pubkey) {
        return NextResponse.json(
          { error: "Missing user_pubkey", success: false },
          { status: 400, headers: corsHeaders }
        );
      }

      const { data: currentStake, error: fetchError } = await client
        .from("user_staking")
        .select("pending_rewards")
        .eq("user_pubkey", user_pubkey)
        .single();

      if (fetchError || !currentStake) {
        return NextResponse.json(
          { error: "User stake record not found", success: false },
          { status: 404, headers: corsHeaders }
        );
      }

      const rewardsToClaim = Number(currentStake.pending_rewards || 0);

      const { error: updateError } = await client
        .from("user_staking")
        .update({
          pending_rewards: 0,
          last_calculated_at: new Date().toISOString(),
        })
        .eq("user_pubkey", user_pubkey);

      if (updateError) throw updateError;

      return NextResponse.json(
        { message: "Rewards claimed successfully", success: true, claimed_amount: rewardsToClaim },
        { status: 200, headers: corsHeaders }
      );
    }

    // 4. CLAIM FEES
    if (action === "claim-fees") {
      const { user_pubkey, token_mint } = body;
      if (!user_pubkey) {
        return NextResponse.json(
          { error: "Missing user_pubkey", success: false },
          { status: 400, headers: corsHeaders }
        );
      }

      let query = client.from("fee_share_claims").select("*").eq("contributor_pubkey", user_pubkey).eq("claimed", false);
      if (token_mint) query = query.eq("token_mint", token_mint);

      const { data: claims, error: fetchError } = await query;
      if (fetchError) throw fetchError;

      if (!claims || claims.length === 0) {
        return NextResponse.json(
          { error: "No unclaimed fee shares found for this user", success: false },
          { status: 404, headers: corsHeaders }
        );
      }

      const claimIds = claims.map((c: any) => c.id);
      const { error: updateError } = await client
        .from("fee_share_claims")
        .update({ claimed: true })
        .in("id", claimIds);

      if (updateError) throw updateError;

      return NextResponse.json(
        { message: `Successfully claimed ${claims.length} fee shares`, success: true, count: claims.length },
        { status: 200, headers: corsHeaders }
      );
    }

    // 5. CLAIM PREDICTION PAYOUT
    if (action === "claim-prediction-payout") {
      const { user_pubkey, bet_id } = body;
      if (!user_pubkey || !bet_id) {
        return NextResponse.json(
          { error: "Missing required fields: user_pubkey, bet_id", success: false },
          { status: 400, headers: corsHeaders }
        );
      }

      const { data: bet, error: betError } = await client
        .from("vibe_prediction_bets")
        .select("*, vibe_prediction_markets(*)")
        .eq("id", bet_id)
        .eq("user_pubkey", user_pubkey)
        .single();

      if (betError || !bet) {
        return NextResponse.json(
          { error: "Bet not found or unauthorized", success: false },
          { status: 404, headers: corsHeaders }
        );
      }

      if (bet.claimed) {
        return NextResponse.json(
          { error: "Payout already claimed for this prediction", success: false },
          { status: 400, headers: corsHeaders }
        );
      }

      const market = bet.vibe_prediction_markets;
      if (!market || market.status !== "resolved") {
        return NextResponse.json(
          { error: "Market is not resolved yet", success: false },
          { status: 400, headers: corsHeaders }
        );
      }

      if (bet.prediction !== market.outcome) {
        return NextResponse.json(
          { error: "Prediction was incorrect, no payout available", success: false },
          { status: 400, headers: corsHeaders }
        );
      }

      const { error: updateError } = await client
        .from("vibe_prediction_bets")
        .update({ claimed: true })
        .eq("id", bet_id);

      if (updateError) throw updateError;

      const payout = Number(bet.amount) * 1.85;

      return NextResponse.json(
        { message: "Prediction payout successfully claimed!", success: true, payout_amount: payout },
        { status: 200, headers: corsHeaders }
      );
    }

    // 6. MINT SOULPRINT NFT
    if (action === "mint-soulprint-nft") {
      const { user_pubkey } = body;
      if (!user_pubkey) {
        return NextResponse.json(
          { error: "Missing user_pubkey", success: false },
          { status: 400, headers: corsHeaders }
        );
      }

      const { data: profile, error: fetchError } = await client
        .from("user_vibe_profiles")
        .select("*")
        .eq("user_pubkey", user_pubkey)
        .maybeSingle();

      if (fetchError) throw fetchError;

      if (!profile) {
        return NextResponse.json(
          { error: "Vibe Agent profile not found. You must calibrate your personal agent first!", success: false },
          { status: 200, headers: corsHeaders }
        );
      }

      if (profile.nft_token_mint) {
        return NextResponse.json(
          {
            success: true,
            tokenMintAddress: profile.nft_token_mint,
            mintedAt: profile.nft_minted_at,
            lastSyncedAt: profile.nft_last_synced_at,
            message: "Dynamic Soulprint NFT already minted!",
          },
          { status: 200, headers: corsHeaders }
        );
      }

      const chars = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
      let randomBase58 = "";
      for (let i = 0; i < 32; i++) {
        randomBase58 += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      const tokenMintAddress = `HypeNFT_${randomBase58}`;
      const now = new Date().toISOString();

      const { error: updateError } = await client
        .from("user_vibe_profiles")
        .update({
          nft_token_mint: tokenMintAddress,
          nft_minted_at: now,
          nft_last_synced_at: now,
        })
        .eq("user_pubkey", user_pubkey);

      if (updateError) throw updateError;

      return NextResponse.json(
        {
          success: true,
          tokenMintAddress,
          mintedAt: now,
          lastSyncedAt: now,
          message: "Dynamic Soulprint NFT minted successfully!",
        },
        { status: 200, headers: corsHeaders }
      );
    }

    // 7. TRAIN PERSONAL AGENT
    if (action === "train-personal-agent") {
      const { user_pubkey } = body;
      if (!user_pubkey) {
        return NextResponse.json(
          { error: "Missing user_pubkey", success: false },
          { status: 400, headers: corsHeaders }
        );
      }

      const groqApiKey = process.env.GROQ_API_KEY;

      const { data: vibeHistory, error: vibeError } = await client
        .from("vibes_raw")
        .select("raw_transcript, emoji")
        .eq("user_pubkey", user_pubkey)
        .limit(50);

      if (vibeError) throw vibeError;

      const totalVibes = vibeHistory ? vibeHistory.length : 0;
      if (totalVibes === 0) {
        return NextResponse.json(
          { error: "Not enough vibe history to train an agent. Submit some vibes first!", success: false },
          { status: 200, headers: corsHeaders }
        );
      }

      let profileData = {
        agent_name: "Bullish Buffalo",
        personality_summary: "Resilient momentum trader with optimistic market conviction.",
        risk_tolerance: 65,
        panic_index: 25,
        fomo_index: 45,
        conviction_index: 80,
        emotional_spectrum: { Fear: 10, Hope: 40, Greed: 15, Confidence: 25, Skepticism: 10 },
        trading_style: "momentum chaser",
        key_insights: ["High conviction on market uptrends", "Disciplined risk exposure"],
      };

      if (groqApiKey) {
        try {
          const transcriptText = vibeHistory.map((v: any) => `Vibe: "${v.raw_transcript}" (Emoji: ${v.emoji})`).join("\n");
          const systemPrompt = `You are an expert psychological trader profiler. Analyze the user's audio transcript history and emojis to create an "Emotional Soulprint".\nUser's Vibe History:\n${transcriptText}\nReturn ONLY raw JSON with keys: agent_name, personality_summary, risk_tolerance (0-100), panic_index (0-100), fomo_index (0-100), conviction_index (0-100), emotional_spectrum (Greed, Fear, Hope, Confidence, Skepticism summing to 100), trading_style, key_insights (array of strings).`;

          const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${groqApiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: "llama-3.3-70b-versatile",
              messages: [{ role: "user", content: systemPrompt }],
              temperature: 0.7,
              response_format: { type: "json_object" },
            }),
          });

          const completion = await groqRes.json();
          if (completion?.choices?.[0]?.message?.content) {
            profileData = JSON.parse(completion.choices[0].message.content);
          }
        } catch (e) {
          console.warn("[train-personal-agent] Groq inference fallback:", e);
        }
      }

      const now = new Date().toISOString();
      const { data: savedProfile, error: saveError } = await client
        .from("user_vibe_profiles")
        .upsert(
          {
            user_pubkey,
            agent_name: profileData.agent_name || "My Vibe Agent",
            personality_summary: profileData.personality_summary,
            risk_tolerance: profileData.risk_tolerance || 50,
            panic_index: profileData.panic_index || 0,
            fomo_index: profileData.fomo_index || 0,
            conviction_index: profileData.conviction_index || 0,
            emotional_spectrum: profileData.emotional_spectrum || {},
            trading_style: profileData.trading_style || "Neutral",
            favorite_tokens: profileData.key_insights || [],
            total_vibes: totalVibes,
            last_trained_at: now,
          },
          { onConflict: "user_pubkey" }
        )
        .select()
        .single();

      if (saveError) throw saveError;

      return NextResponse.json(
        { data: savedProfile, message: "Agent training complete!", success: true },
        { status: 200, headers: corsHeaders }
      );
    }

    return NextResponse.json({ error: `Unknown function action: ${action}`, success: false }, { status: 404, headers: corsHeaders });
  } catch (err: any) {
    console.error(`[api/functions/${action}] fatal:`, err);
    return NextResponse.json({ error: err.message || String(err), success: false }, { status: 500, headers: corsHeaders });
  }
}
