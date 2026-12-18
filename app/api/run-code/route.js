import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/app/lib/db";
import { isExecutorConfigured, isSupportedLanguage, runBatch } from "@/lib/code-runner";

// Helper to wrap user code in proper boilerplate
function wrapCodeWithBoilerplate(userCode, language, problem) {
  // Imported problems ship a complete stdin/stdout driver; wrapping would break it.
  if (problem.hasDriverCode) return userCode;

  const functionName = extractMainFunctionName(problem.title, language);

  // Check if code contains locked sections
  const hasLockedSections =
    userCode.includes("BEGIN LOCKED") && userCode.includes("END LOCKED");

  // If it has locked sections, preserve them and only use the user-editable parts
  if (hasLockedSections) {
    return userCode; // Keep the locked sections intact
  }

  // Otherwise use the original wrapping logic for backward compatibility
  switch (language) {
    case "javascript":
      // Check if the code already has module.exports
      if (!userCode.includes("module.exports")) {
        return `${userCode.trim()}\n\n// Auto-added for testing\nmodule.exports = ${functionName};`;
      }
      return userCode;

    case "python":
      // Check if the code already has main block
      if (!userCode.includes('if __name__ == "__main__"')) {
        return `${userCode.trim()}\n\n# Auto-added for testing\nif __name__ == "__main__":\n    import json\n    import sys\n    # Example test\n    print(${functionName}(*json.loads(sys.argv[1])))`;
      }
      return userCode;

    case "java":
      // If the code doesn't have a main method, add one
      if (!userCode.includes("public static void main")) {
        // Check if the code has the Solution class
        if (!userCode.includes("class Solution")) {
          return `import java.util.*;\n\nclass Solution {\n    ${userCode.trim()}\n    \n    // Auto-added for testing\n    public static void main(String[] args) {\n        Solution solution = new Solution();\n        // Example test will be run\n    }\n}`;
        } else {
          // Find the end of the Solution class and add main method there
          const lastBraceIndex = userCode.lastIndexOf("}");
          if (lastBraceIndex !== -1) {
            return (
              userCode.substring(0, lastBraceIndex) +
              "\n    // Auto-added for testing\n    public static void main(String[] args) {\n        Solution solution = new Solution();\n        // Example test will be run\n    }\n}"
            );
          }
        }
      }
      return userCode;

    case "cpp":
      // If the code doesn't have a main function, add one
      if (!userCode.includes("int main(")) {
        // Check if code has the Solution class
        if (!userCode.includes("class Solution")) {
          return `#include <vector>\n#include <iostream>\n\nclass Solution {\npublic:\n    ${userCode.trim()}\n};\n\n// Auto-added for testing\nint main() {\n    Solution solution;\n    // Example test will be run\n    return 0;\n}`;
        } else {
          // Add main function after the Solution class
          return `${userCode.trim()}\n\n// Auto-added for testing\nint main() {\n    Solution solution;\n    // Example test will be run\n    return 0;\n}`;
        }
      }
      return userCode;
  }

  return userCode; // Default fallback
}

// Helper to extract main function name from problem title
function extractMainFunctionName(title, language) {
  if (!title) return language === "javascript" ? "solve" : "solve";

  // Convert title to function name format based on language conventions
  let functionName = title
    .toLowerCase()
    .replace(/[^\w\s]/g, "") // Remove special characters
    .replace(/\s+/g, "_"); // Replace spaces with underscores

  switch (language) {
    case "javascript":
      // Convert to camelCase for JavaScript
      functionName = functionName
        .split("_")
        .map((word, index) =>
          index === 0 ? word : word.charAt(0).toUpperCase() + word.slice(1),
        )
        .join("");
      break;

    case "python":
      // Python uses snake_case
      functionName = functionName.replace(/([A-Z])/g, "_$1").toLowerCase();
      if (functionName.startsWith("_")) {
        functionName = functionName.substring(1);
      }
      break;

    case "java":
    case "cpp":
      // Java/C++ methods are typically camelCase
      functionName = functionName
        .split("_")
        .map((word, index) =>
          index === 0 ? word : word.charAt(0).toUpperCase() + word.slice(1),
        )
        .join("");
      break;
  }

  return functionName || (language === "javascript" ? "solve" : "solve");
}

export async function POST(request) {
  try {
    if (!isExecutorConfigured()) {
      return NextResponse.json(
        {
          message:
            "Code execution service is not configured. Please contact an administrator.",
        },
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
      isSubmission = false,
    } = await request.json();

    // Validate input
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

    // Get the problem and its test cases
    const problem = await prisma.problem.findUnique({
      where: { id: problemId },
      include: {
        testCasesRel: {
          // If it's a submission, include hidden test cases as well
          // For normal code runs, only use example test cases
          where: isSubmission ? {} : { isExample: true },
        },
      },
    });

    if (!problem) {
      return NextResponse.json(
        { message: "Problem not found" },
        { status: 404 },
      );
    }

    const completeCode = wrapCodeWithBoilerplate(code, language, problem);

    const tests = problem.testCasesRel;
    const results = await runBatch({
      language,
      code: completeCode,
      stdins: tests.map((t) => t.input),
      expectedOutputs: tests.map((t) => t.expectedOutput || t.output),
      timeoutMs: 60_000,
    });

    const testResults = results.map((result, index) => {
      const testCase = tests[index];
      const base = {
        testCaseNumber: index + 1,
        input: testCase.input,
        expectedOutput: testCase.expectedOutput || testCase.output,
      };
      if (!result) {
        return { ...base, output: "", passed: false, status: "Timed Out", error: "Timed out waiting for the judge" };
      }
      const passed = result.status.id === 3; // 3 is "Accepted"
      return {
        ...base,
        output: (result.stdout || "").trim(),
        stderr: result.stderr || null,
        passed,
        status: result.status.description,
        error: passed ? null : result.compile_output || result.stderr || result.message || null,
        executionTime: result.time != null ? parseFloat(result.time) : null, // seconds
        memoryUsed: result.memory ?? null, // KB
      };
    });

    const allPassed = testResults.length > 0 && testResults.every((r) => r.passed);
    const compileFailure = results.find((r) => r?.status?.id === 6);

    return NextResponse.json(
      {
        status: allPassed ? "ACCEPTED" : compileFailure ? "COMPILE_ERROR" : "WRONG_ANSWER",
        statusMessage: allPassed
          ? "All test cases passed!"
          : compileFailure
            ? "Your code failed to compile."
            : "One or more test cases failed.",
        compileError: compileFailure ? compileFailure.compile_output || compileFailure.stderr || null : undefined,
        testResults: testResults,
        consoleOutput: testResults
          .map(
            (r) =>
              `Test Case ${r.testCaseNumber}:\nInput:\n${r.input}\nExpected Output:\n${r.expectedOutput}\nYour Output:\n${r.output}\nResult: ${r.passed ? "Passed" : "Failed"}\n`,
          )
          .join("\n"),
      },
      { status: 200 },
    );
  } catch (error) {
    console.error(
      "Code execution error:",
      error.response ? error.response.data : error.message,
    );
    return NextResponse.json(
      { message: "An unexpected error occurred during code execution." },
      { status: 500 },
    );
  }
}
