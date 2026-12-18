import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/app/lib/db";
import { isExecutorConfigured, isSupportedLanguage, runBatch } from "@/lib/code-runner";
import { redisHelpers } from "@/lib/redis";

const calculatePoints = (difficulty) => {
  switch (difficulty) {
    case "EASY":
      return 20;
    case "MEDIUM":
      return 50;
    case "HARD":
      return 100;
    default:
      return 10;
  }
};

async function getLeaderboard(challengeId) {
  const participants = await prisma.challengeParticipant.findMany({
    where: { challengeId },
    orderBy: [{ score: "desc" }, { problemsSolved: "desc" }],
    include: {
      user: {
        select: {
          id: true,
          name: true,
          image: true,
        },
      },
    },
  });
  return participants;
}

export async function POST(request) {
  try {
    if (!isExecutorConfigured()) {
      return NextResponse.json(
        { message: "Code execution service is not configured." },
        { status: 500 },
      );
    }

    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    const {
      code,
      language,
      problemId,
      challengeId = null,
    } = await request.json();

    if (!code || !language || !problemId) {
      return NextResponse.json(
        { message: "Missing required parameters" },
        { status: 400 },
      );
    }

    if (!isSupportedLanguage(language)) {
      return NextResponse.json(
        { message: `Language '${language}' is not supported.` },
        { status: 400 },
      );
    }

    // Get problem with test cases
    const problem = await prisma.problem.findUnique({
      where: { id: problemId },
      include: {
        // Examples first, so the client's case numbering matches the problem page.
        testCasesRel: { orderBy: [{ isHidden: "asc" }, { id: "asc" }] },
      },
    });

    if (!problem) {
      return NextResponse.json(
        { message: "Problem not found" },
        { status: 404 },
      );
    }

    const tests = problem.testCasesRel;
    const results = await runBatch({
      language,
      code,
      stdins: tests.map((t) => t.input),
      expectedOutputs: tests.map((t) => t.expectedOutput || t.output),
      timeoutMs: 60_000,
    });

    // Process test results
    const testResults = results.map((result, index) => {
      const r = result || { status: { id: 13, description: "Timed Out" }, message: "Timed out waiting for the judge" };
      const passed = r.status.id === 3;
      return {
        testCaseNumber: index + 1,
        hidden: !!tests[index].isHidden,
        input: tests[index].input,
        expectedOutput: tests[index].expectedOutput || tests[index].output,
        output: (r.stdout || "").trim(),
        stderr: r.stderr || null,
        passed,
        status: r.status.description,
        error: passed ? null : r.compile_output || r.stderr || r.message || null,
        executionTime: r.time != null ? parseFloat(r.time) : null, // seconds
        memoryUsed: r.memory ?? null, // KB
      };
    });

    const allPassed = testResults.every((r) => r.passed);
    let status = "WRONG_ANSWER";
    if (allPassed) {
      status = "ACCEPTED";
    } else if (testResults.some((r) => r.status === "Compilation Error")) {
      status = "COMPILE_ERROR";
    }

    // Create submission record
    const submission = await prisma.submission.create({
      data: {
        userId: session.user.id,
        problemId,
        language,
        code,
        status,
        executionTime: Math.round(
          Math.max(...testResults.map((r) => r.executionTime || 0)) * 1000,
        ),
        memoryUsed: Math.round(
          Math.max(...testResults.map((r) => r.memoryUsed || 0)),
        ),
        challengeId,
        results: testResults,
        pointsEarned: allPassed ? calculatePoints(problem.difficulty) : 0,
        score: allPassed ? calculatePoints(problem.difficulty) : 0,
      },
    });

    let pointsAwarded = 0;
    if (status === "ACCEPTED") {
      pointsAwarded = calculatePoints(problem.difficulty);

      // Update challenge participant score if in a challenge
      if (challengeId) {
        await prisma.challengeParticipant.upsert({
          where: {
            userId_challengeId: {
              userId: session.user.id,
              challengeId,
            },
          },
          update: {
            score: { increment: pointsAwarded },
            problemsSolved: { increment: 1 },
          },
          create: {
            userId: session.user.id,
            challengeId,
            score: pointsAwarded,
            problemsSolved: 1,
          },
        });

        // Emit leaderboard update through socket.io
        const newLeaderboard = await getLeaderboard(challengeId);
        if (global.io) {
          global.io.to(`challenge:${challengeId}`).emit("leaderboardUpdate", {
            leaderboard: newLeaderboard,
            lastSubmission: {
              userId: session.user.id,
              problemId,
              points: pointsAwarded,
              timestamp: new Date(),
            },
          });
        }
      }

      // This part seems to be causing issues with a non-existent model.
      // I will comment it out as it seems to be from a previous schema.
      /*
      // Mark problem as solved for the user
      await prisma.userProblem.upsert({
        where: {
          userId_problemId: {
            userId: session.user.id,
            problemId
          }
        },
        update: {
          solved: true,
          lastSolved: new Date()
        },
        create: {
          userId: session.user.id,
          problemId,
          solved: true,
          lastSolved: new Date()
        }
      });
      */
    }

    // Invalidate caches after successful submission
    if (status === "ACCEPTED") {
      // Invalidate user profile and stats
      await redisHelpers.invalidateUserProfile(session.user.id);

      // Invalidate global leaderboard since rankings may have changed
      await redisHelpers.invalidateLeaderboard();

      // If part of a challenge, invalidate leaderboard
      if (challengeId) {
        await redisHelpers.invalidateChallenge(challengeId);
      }
    }

    const compileFailure = testResults.find((r) => r.status === "Compilation Error");

    return NextResponse.json({
      status,
      statusMessage: allPassed
        ? "All test cases passed!"
        : compileFailure
          ? "Your code failed to compile."
          : "One or more test cases failed.",
      compileError: compileFailure?.error || undefined,
      // Hidden cases stay secret: the client only learns the verdict.
      testResults: testResults.map((r) =>
        r.hidden
          ? {
              testCaseNumber: r.testCaseNumber,
              hidden: true,
              passed: r.passed,
              status: r.status,
              executionTime: r.executionTime,
              memoryUsed: r.memoryUsed,
              error: r.status === "Compilation Error" ? r.error : null,
            }
          : r,
      ),
      pointsAwarded,
    });
  } catch (error) {
    console.error("Submission Error:", error);
    return NextResponse.json(
      { message: "An unexpected error occurred.", error: error.message },
      { status: 500 },
    );
  }
}
